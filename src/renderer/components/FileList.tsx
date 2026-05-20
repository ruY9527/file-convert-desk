import React from 'react';
import { FileInfo, FileFormat } from '../../types';

interface FileListProps {
  files: FileInfo[];
  fileSettings: { targetFormat: FileFormat; outputPath?: string }[];
  onRemove: (index: number) => void;
  onFormatChange: (index: number, format: FileFormat) => void;
  onOutputPathChange: (index: number, path: string) => void;
}

const formatIcons: Record<string, string> = {
  pdf: '📄',
  docx: '📝',
  md: '📋',
  html: '🌐',
  txt: '📃'
};

const formatNames: Record<string, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  md: 'Markdown',
  html: 'HTML',
  txt: 'TXT'
};

const allFormats: FileFormat[] = ['pdf', 'docx', 'md', 'html', 'txt'];

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const FileList: React.FC<FileListProps> = ({ files, fileSettings, onRemove, onFormatChange, onOutputPathChange }) => {
  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>已选择的文件</h3>
      <ul className="file-list">
        {files.map((file, index) => {
          const settings = fileSettings[index] || { targetFormat: 'docx' as FileFormat };
          return (
            <li key={index} className="file-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span className="file-icon">
                  {formatIcons[file.format] || '📄'}
                </span>
                <div className="file-info">
                  <div className="file-name">{file.name}</div>
                  <div className="file-meta">
                    {formatNames[file.format] || file.format} · {formatFileSize(file.size)}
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
                    value={settings.targetFormat}
                    onChange={(e) => onFormatChange(index, e.target.value as FileFormat)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: '1px solid #d9d9d9',
                      fontSize: '13px',
                      background: '#fff'
                    }}
                  >
                    {allFormats.map(f => (
                      <option key={f} value={f}>{formatNames[f]}</option>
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
