import React, { useState } from 'react';
import { FileInfo, FileFormat } from '../../types';
import { FORMAT_ICONS, FORMAT_NAMES, RECOMMENDED_FORMAT, SUPPORTED_FORMATS, availableTargets, formatFileSize } from '../utils/file';

interface FileListProps {
  files: FileInfo[];
  fileSettings: { targetFormat: FileFormat; outputPath?: string }[];
  onRemove: (index: number) => void;
  onFormatChange: (index: number, format: FileFormat) => void;
  onOutputPathChange: (index: number, path: string) => void;
  onBulkFormatChange: (format: FileFormat) => void;
}

const FileList: React.FC<FileListProps> = ({ files, fileSettings, onRemove, onFormatChange, onOutputPathChange, onBulkFormatChange }) => {
  const [bulkFormat, setBulkFormat] = useState<FileFormat>('pdf');

  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>已选择的文件</h3>

      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '13px', color: '#666' }}>全部转为</span>
        <select
          className="format-select"
          value={bulkFormat}
          onChange={(e) => setBulkFormat(e.target.value as FileFormat)}
        >
          {SUPPORTED_FORMATS.map(format => (
            <option key={format} value={format}>{FORMAT_NAMES[format]}</option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onBulkFormatChange(bulkFormat)}
        >
          应用到全部
        </button>
        <span style={{ fontSize: '12px', color: '#999' }}>已是该格式的文件会自动跳过</span>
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
                    移除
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
                  转为
                  <select
                    value={selectedFormat}
                    onChange={(e) => onFormatChange(index, e.target.value as FileFormat)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: '1px solid #d9d9d9',
                      fontSize: '13px',
                      background: '#fff'
                    }}
                  >
                    {availableFormats.map(f => (
                      <option key={f} value={f}>{FORMAT_NAMES[f]}{f === recommended ? '（推荐）' : ''}</option>
                    ))}
                  </select>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1 }}>
                  保存到
                  <input
                    type="text"
                    value={settings.outputPath || ''}
                    placeholder="默认路径"
                    onChange={(e) => onOutputPathChange(index, e.target.value)}
                    style={{
                      flex: 1,
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: '1px solid #d9d9d9',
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
