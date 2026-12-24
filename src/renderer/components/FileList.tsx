import React, { useState } from 'react';
import { FileInfo, FileFormat } from '../../types';
import { FORMAT_NAMES, RECOMMENDED_FORMAT, availableTargets, formatFileSize } from '../utils/file';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { Archive, ArrowRight, ChevronRight, File, X } from './Icons';

export type FileDuplicateBadge =
  | { kind: 'active'; progress: number }
  | { kind: 'completed'; hint?: string };

interface FileListProps {
  files: FileInfo[];
  fileSettings: { targetFormat: FileFormat; outputPath?: string }[];
  outputFormats: FileFormat[];
  onRemove: (index: number) => void;
  onFormatChange: (index: number, format: FileFormat) => void;
  onOutputPathChange: (index: number, path: string) => void;
  onBulkFormatChange: (format: FileFormat) => void;
  /** v3.2：按文件路径索引的队列中 / 已转过状态徽章 */
  fileBadges?: Record<string, FileDuplicateBadge>;
  onOpenTaskCenter?: () => void;
}

/** v2.6 阶段 2：清爽单行文件列表，自定义输出路径按需展开，外层不再包裹 .card */
const FileList: React.FC<FileListProps> = ({
  files, fileSettings, outputFormats, onRemove, onFormatChange, onOutputPathChange, onBulkFormatChange,
  fileBadges = {}, onOpenTaskCenter
}) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [bulkFormat, setBulkFormat] = useState<FileFormat>('pdf');
  const [expandedPaths, setExpandedPaths] = useState<Record<string, boolean>>({});

  const togglePath = (id: string) => {
    setExpandedPaths(prev => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="file-list-panel">
      <div className="file-list-header">
        <h3>{t('selectedFiles')}</h3>
        <div className="file-list-bulk">
          <span className="file-list-bulk-label">{t('bulkSetAll')}</span>
          <select
            className="select select-sm"
            style={{ width: 'auto' }}
            value={outputFormats.includes(bulkFormat) ? bulkFormat : outputFormats[0]}
            onChange={e => setBulkFormat(e.target.value as FileFormat)}
          >
            {outputFormats.map(format => (
              <option key={format} value={format}>{FORMAT_NAMES[format]}</option>
            ))}
          </select>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onBulkFormatChange(bulkFormat)}>
            {t('applyToAll')}
          </button>
        </div>
      </div>
      <div className="file-list-hint">{t('bulkSkipHint')}</div>

      <ul className="file-list">
        {files.map((file, index) => {
          const settings = fileSettings[index] || { targetFormat: 'docx' as FileFormat };
          const availableFormats = availableTargets(file.format);
          const recommended = RECOMMENDED_FORMAT[file.format];
          const selectedFormat = availableFormats.includes(settings.targetFormat)
            ? settings.targetFormat
            : availableFormats[0];
          const expanded = expandedPaths[file.id] === true;
          const badge = fileBadges[file.path];
          return (
            <li key={file.id} className="file-item">
              <div className="file-row">
                <span className="file-icon" aria-hidden="true"><File size={16} /></span>
                <div className="file-info">
                  <div className="file-name" title={file.path}>{file.name}</div>
                  <div className="file-meta">
                    <span>{FORMAT_NAMES[file.format]} · {formatFileSize(file.size)}</span>
                    {badge && (badge.kind === 'active' ? (
                      <button
                        type="button"
                        className="file-dup-badge queued"
                        onClick={onOpenTaskCenter}
                        title={t('dupBadgeQueued', { percent: badge.progress })}
                      >{t('dupBadgeQueued', { percent: badge.progress })}</button>
                    ) : (
                      <span
                        className="file-dup-badge converted"
                        title={badge.hint || t('dupBadgeConverted')}
                      >{t('dupBadgeConverted')}</span>
                    ))}
                  </div>
                </div>
                <span className="file-arrow" aria-hidden="true"><ArrowRight size={14} /></span>
                <select
                  className="select select-sm file-format-select"
                  value={selectedFormat}
                  aria-label={`${file.name} ${t('convertTo')}`}
                  onChange={e => onFormatChange(index, e.target.value as FileFormat)}
                >
                  {availableFormats.map(f => (
                    <option key={f} value={f}>{FORMAT_NAMES[f]}{f === recommended ? t('recommended') : ''}</option>
                  ))}
                </select>
                {file.format === 'eml' && (
                  <button
                    type="button"
                    className="icon-btn"
                    title={t('emlExportAttachments')}
                    aria-label={t('emlExportAttachments')}
                    onClick={() => void window.electronAPI?.emlExportAttachments(file.path)
                      .then(paths => toast(t('emlAttachmentsCount', { count: paths.length }), 'info'))
                      .catch(() => toast(t('emlNoAttachments'), 'warning'))}
                  ><Archive size={15} /></button>
                )}
                <button
                  type="button"
                  className={`icon-btn ${expanded || settings.outputPath ? 'active' : ''}`}
                  title={t('customPath')}
                  aria-label={t('customPath')}
                  aria-expanded={expanded}
                  onClick={() => togglePath(file.id)}
                >
                  <ChevronRight size={15} className={expanded ? 'chevron-rotated' : ''} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title={t('remove')}
                  aria-label={`${t('remove')} ${file.name}`}
                  onClick={() => onRemove(index)}
                >
                  <X size={15} />
                </button>
              </div>

              {expanded ? (
                <div className="file-row-detail">
                  <label className="file-path-label">
                    <span>{t('saveTo')}</span>
                    <input
                      className="input input-sm"
                      type="text"
                      value={settings.outputPath || ''}
                      placeholder={t('defaultPath')}
                      onChange={e => onOutputPathChange(index, e.target.value)}
                    />
                  </label>
                </div>
              ) : settings.outputPath ? (
                <div className="file-path-hint" title={settings.outputPath}>
                  {t('customPath')}：{settings.outputPath}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default FileList;
