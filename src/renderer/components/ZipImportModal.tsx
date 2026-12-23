import React, { useEffect, useRef, useState } from 'react';
import { FileFormat, FileInfo } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { FORMAT_NAMES } from '../utils/file';
import { Archive, Check } from './Icons';

interface ZipImportModalProps {
  zipPath: string;
  outputFormats: FileFormat[];
  onUseFiles: (infos: FileInfo[], tempDir: string, repack: boolean, targetFormat: FileFormat) => void;
  onClose: () => void;
}

type Inspection = Awaited<ReturnType<NonNullable<Window['electronAPI']>['inspectZip']>>;

/** 压缩包安全解压清单弹窗：勾选文件、选择目标格式、可选重新打包 */
const ZipImportModal: React.FC<ZipImportModalProps> = ({
  zipPath, outputFormats, onUseFiles, onClose
}) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [targetFormat, setTargetFormat] = useState<FileFormat>('pdf');
  const [repack, setRepack] = useState(false);
  useModalA11y(ref, onClose);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    window.electronAPI?.inspectZip(zipPath)
      .then(result => {
        if (cancelled) {
          void window.electronAPI?.zipCleanup(result.tempDir);
          return;
        }
        setInspection(result);
        setSelected(new Set(result.files.map(file => file.absPath)));
        setLoading(false);
      })
      .catch(err => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [zipPath]);

  const cancel = () => {
    if (inspection) void window.electronAPI?.zipCleanup(inspection.tempDir);
    onClose();
  };

  const toggle = (absPath: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(absPath)) next.delete(absPath);
      else next.add(absPath);
      return next;
    });
  };

  const confirm = () => {
    if (!inspection || selected.size === 0) return;
    const infos: FileInfo[] = inspection.files
      .filter(file => selected.has(file.absPath))
      .map(file => ({
        id: `${file.absPath}:${Math.random().toString(36).slice(2)}`,
        path: file.absPath,
        name: file.name,
        format: file.format,
        size: file.size
      }));
    onUseFiles(infos, inspection.tempDir, repack, targetFormat);
  };

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) cancel(); }}>
      <div className="modal zip-import-modal" ref={ref} role="dialog" aria-modal="true" aria-label={t('zipImportTitle')} tabIndex={-1}>
        <div className="modal-title"><Archive /> {t('zipImportTitle')}</div>
        <div className="modal-body" style={{ marginTop: '10px' }}>
          {loading && <div className="doc-tools-empty">{t('zipReading')}</div>}
          {error && <div className="history-error">{error}</div>}
          {!loading && !error && inspection && (
            <div className="zip-import-body">
              <div className="zip-import-meta">{t('zipSummary', { count: inspection.files.length, skipped: inspection.skippedCount })}</div>
              {inspection.warnings.length > 0 && (
                <div className="zip-import-warning">{inspection.warnings.join('；')}</div>
              )}
              {inspection.files.length === 0 ? (
                <div className="doc-tools-empty">{t('zipNoSupportedFiles')}</div>
              ) : (
                <>
                  <div className="zip-import-list" role="group" aria-label={t('zipSelectFiles')}>
                    {inspection.files.map(file => (
                      <label key={file.absPath} className="zip-import-row">
                        <input
                          type="checkbox"
                          checked={selected.has(file.absPath)}
                          onChange={() => toggle(file.absPath)}
                        />
                        <span className="zip-import-name" title={file.entryName}>{file.entryName}</span>
                        <span className="zip-import-format">{FORMAT_NAMES[file.format]}</span>
                      </label>
                    ))}
                  </div>
                  <div className="zip-import-controls">
                    <label className="doc-tools-label">{t('convertTo')}</label>
                    <select
                      className="select select-sm"
                      value={targetFormat}
                      onChange={e => setTargetFormat(e.target.value as FileFormat)}
                    >
                      {outputFormats.map(format => (
                        <option key={format} value={format}>{FORMAT_NAMES[format]}</option>
                      ))}
                    </select>
                    <label className="doc-check">
                      <input type="checkbox" checked={repack} onChange={e => setRepack(e.target.checked)} />
                      <span>{t('zipRepack')}</span>
                    </label>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={cancel}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={loading || !!error || !inspection || selected.size === 0}
            onClick={confirm}
          >
            <Check /> {t('zipUseFiles')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ZipImportModal;
