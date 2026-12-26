import React, { useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type { DedupeReport } from '../../../converter/file-dedupe';
import { formatBytes } from '../../utils/file';

function pruneTrashed(report: DedupeReport, trashed: string[]): DedupeReport {
  const trashedSet = new Set(trashed.map(p => p.toLowerCase()));
  const duplicateGroups = report.duplicateGroups
    .map(group => {
      const files = group.files.filter(f => !trashedSet.has(f.path.toLowerCase()));
      return { ...group, files, reclaimableBytes: group.size * Math.max(0, files.length - 1) };
    })
    .filter(group => group.files.length >= 2);
  const duplicateFileCount = duplicateGroups.reduce((sum, g) => sum + g.files.length, 0);
  const reclaimableBytes = duplicateGroups.reduce((sum, g) => sum + g.reclaimableBytes, 0);
  return { ...report, duplicateGroups, duplicateFileCount, reclaimableBytes };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const DedupeTab: React.FC = () => {
  const { t } = useTranslation();
  const [rootDir, setRootDir] = useState('');
  const [scanning, setScanning] = useState(false);
  const [report, setReport] = useState<DedupeReport | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exported, setExported] = useState<string[]>([]);
  const [trashConfirm, setTrashConfirm] = useState(false);
  const [trashBusy, setTrashBusy] = useState(false);
  const [dedupeNotice, setDedupeNotice] = useState<string | null>(null);
  const [dedupeError, setDedupeError] = useState<string | null>(null);

  const pickFolder = async () => {
    const picked = await window.electronAPI?.selectFolder();
    if (picked) {
      setRootDir(picked);
      setReport(null);
      setSelected(new Set());
      setExported([]);
      setTrashConfirm(false);
      setDedupeNotice(null);
      setDedupeError(null);
    }
  };

  const handleScan = async () => {
    if (!rootDir || !window.electronAPI) return;
    setScanning(true);
    setDedupeError(null);
    setDedupeNotice(null);
    setExported([]);
    setTrashConfirm(false);
    try {
      const res = await window.electronAPI.fileDedupeScan({ rootDir });
      setReport(res);
      setSelected(new Set());
    } catch (error) {
      setDedupeError(errorText(error));
    } finally {
      setScanning(false);
    }
  };

  const toggleSelected = (filePath: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
    setTrashConfirm(false);
  };

  const handleExport = async (kind: 'sums' | 'csv') => {
    if (!report || !window.electronAPI) return;
    setDedupeError(null);
    try {
      const savePath = await window.electronAPI.selectSavePath(
        kind === 'sums' ? 'sha256sums.txt' : 'duplicates.csv',
        [kind === 'sums' ? 'txt' : 'csv']
      );
      if (!savePath) return;
      const written = await window.electronAPI.fileDedupeExport(
        kind === 'sums' ? { report, sumsPath: savePath } : { report, csvPath: savePath }
      );
      setExported(written);
    } catch (error) {
      setDedupeError(errorText(error));
    }
  };

  const handleTrash = async () => {
    if (!report || !window.electronAPI || selected.size === 0) return;
    setTrashBusy(true);
    setDedupeError(null);
    setDedupeNotice(null);
    try {
      const paths = Array.from(selected);
      const res = await window.electronAPI.fileDedupeTrash({ rootDir: report.rootDir, paths });
      if (res.trashed.length > 0) {
        setReport(prev => (prev ? pruneTrashed(prev, res.trashed) : prev));
      }
      setSelected(new Set());
      setTrashConfirm(false);
      if (res.skipped.length > 0 || res.failed.length > 0) {
        setDedupeNotice(t('organizeTrashPartial', {
          trashed: res.trashed.length, skipped: res.skipped.length, failed: res.failed.length
        }));
      } else {
        setDedupeNotice(t('organizeTrashDone', { count: res.trashed.length }));
      }
    } catch (error) {
      setDedupeError(errorText(error));
    } finally {
      setTrashBusy(false);
    }
  };

  return (
    <div className="organize-pane">
      <p className="doc-tools-intro">{t('organizeDedupeHint')}</p>
      <div className="doc-tools-row" style={{ marginTop: 10 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickFolder()}>
          {t('organizeSelectFolder')}
        </button>
        {rootDir && <span className="doc-tools-path" title={rootDir}>{rootDir}</span>}
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!rootDir || scanning}
          onClick={() => void handleScan()}
        >
          {scanning ? t('organizeScanning') : report ? t('organizeScanRescan') : t('organizeScanRun')}
        </button>
      </div>

      {dedupeError && <div className="organize-error" role="alert">{dedupeError}</div>}
      {dedupeNotice && <div className="organize-notice">{dedupeNotice}</div>}

      {report && (
        <>
          <div className="organize-summary">
            <span>
              {t('organizeSummary', {
                files: report.scannedFiles,
                groups: report.duplicateGroups.length,
                dups: report.duplicateFileCount,
                size: formatBytes(report.reclaimableBytes)
              })}
            </span>
            <span className="organize-hashed">{t('organizeHashedNote', { hashed: report.hashedFiles })}</span>
          </div>
          {report.truncated && (
            <div className="organize-warn">{t('organizeTruncated', { count: report.scannedFiles })}</div>
          )}

          {report.duplicateGroups.length === 0 ? (
            <div className="doc-tools-empty">{t('organizeNoDuplicates')}</div>
          ) : (
            <>
              <div className="doc-tools-row" style={{ marginTop: 10 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('sums')}>
                  {t('organizeExportSums')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('csv')}>
                  {t('organizeExportCsv')}
                </button>
                <span className="organize-hint">{t('organizeSelectHint')}</span>
              </div>
              {exported.length > 0 && (
                <div className="organize-exported">
                  {exported.map(out => (
                    <div key={out}>{t('organizeExported', { path: out })}</div>
                  ))}
                </div>
              )}

              <div className="organize-groups">
                {report.duplicateGroups.map(group => (
                  <div key={group.hash} className="organize-group">
                    <div className="organize-group-head">
                      <code className="organize-hash">{group.hash.slice(0, 16)}…</code>
                      <span>
                        {t('organizeGroupMeta', {
                          count: group.files.length,
                          size: formatBytes(group.size),
                          reclaimable: formatBytes(group.reclaimableBytes)
                        })}
                      </span>
                    </div>
                    {group.files.map(file => (
                      <label key={file.path} className="organize-file-row">
                        <input
                          type="checkbox"
                          checked={selected.has(file.path)}
                          onChange={() => toggleSelected(file.path)}
                        />
                        <span className="organize-file-name">{file.name}</span>
                        <span className="organize-file-path" title={file.path}>{file.path}</span>
                        <span className="organize-file-size">{formatBytes(file.size)}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>

              <div className="organize-trash-bar">
                {selected.size === 0 ? (
                  <span className="organize-hint">{t('organizeNoSelection')}</span>
                ) : trashConfirm ? (
                  <>
                    <span className="organize-warn">{t('organizeTrashWarning')}</span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm organize-danger-btn"
                      disabled={trashBusy}
                      onClick={() => void handleTrash()}
                    >
                      {trashBusy ? t('organizeTrashWorking') : t('organizeTrashConfirm', { count: selected.size })}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={trashBusy}
                      onClick={() => setTrashConfirm(false)}
                    >
                      {t('organizeTrashCancel')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setTrashConfirm(true)}
                  >
                    {t('organizeTrashSelected', { count: selected.size })}
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default DedupeTab;
