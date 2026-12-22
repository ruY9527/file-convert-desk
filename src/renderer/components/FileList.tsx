import React, { useState } from 'react';
import { FileInfo, FileFormat } from '../../types';
import { FORMAT_ICONS, FORMAT_NAMES, RECOMMENDED_FORMAT, availableTargets, formatFileSize } from '../utils/file';
import { useTranslation } from '../../i18n/I18nProvider';

interface FileListProps {
  files: FileInfo[];
  fileSettings: { targetFormat: FileFormat; outputPath?: string }[];
  outputFormats: FileFormat[];
  onRemove: (index: number) => void;
  onFormatChange: (index: number, format: FileFormat) => void;
  onOutputPathChange: (index: number, path: string) => void;
  onBulkFormatChange: (format: FileFormat) => void;
}

const FileList: React.FC<FileListProps> = ({ files, fileSettings, outputFormats, onRemove, onFormatChange, onOutputPathChange, onBulkFormatChange }) => {
  const { t } = useTranslation();
  const [bulkFormat, setBulkFormat] = useState<FileFormat>('pdf');

  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>{t('selectedFiles')}</h3>

      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{t('bulkSetAll')}</span>
        <select
          className="format-select"
          value={outputFormats.includes(bulkFormat) ? bulkFormat : outputFormats[0]}
          onChange={(e) => setBulkFormat(e.target.value as FileFormat)}
        >
          {outputFormats.map(format => (
            <option key={format} value={format}>{FORMAT_NAMES[format]}</option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onBulkFormatChange(bulkFormat)}
        >
          {t('applyToAll')}
        </button>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('bulkSkipHint')}</span>
      </div>

      <ul className="file-list">
        {files.map((file, index) => {
          const settings = fileSettings[index] || { targetFormat: 'docx' as FileFormat };
          const availableFormats = availableTargets(file.format);
          const recommended = RECOMMENDED_FORMAT[file.format];
          const selectedFormat = availableFormats.includes(settings.targetFormat)
            ? settings.targetFormat
            : availableFormats[0];
          return (
            <li key={file.id} className="file-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span className="file-icon">
                  {FORMAT_ICONS[file.format]}
                </span>
                <div className="file-info">
                  <div className="file-name">{file.name}</div>
                  <div className="file-meta">
                    {FORMAT_NAMES[file.format]} · {formatFileSize(file.size)}
                  </div>
                </div>
                <div className="file-actions">
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => onRemove(index)}
                  >
                    {t('remove')}
                  </button>
                </div>
              </div>

              <div style={{
                display: 'flex',
                gap: '12px',
                alignItems: 'center',
                paddingLeft: '36px',
                fontSize: '13px'
              }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                  {t('convertTo')}
                  <select
                    value={selectedFormat}
                    onChange={(e) => onFormatChange(index, e.target.value as FileFormat)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-default)',
                      fontSize: '13px',
                      background: 'var(--bg-surface)'
                    }}
                  >
                    {availableFormats.map(f => (
                      <option key={f} value={f}>{FORMAT_NAMES[f]}{f === recommended ? t('recommended') : ''}</option>
                    ))}
                  </select>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1 }}>
                  {t('saveTo')}
                  <input
                    type="text"
                    value={settings.outputPath || ''}
                    placeholder={t('defaultPath')}
                    onChange={(e) => onOutputPathChange(index, e.target.value)}
                    style={{
                      flex: 1,
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-default)',
                      fontSize: '13px',
                      minWidth: 0
                    }}
                  />
                </label>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default FileList;
