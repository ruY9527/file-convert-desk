import React from 'react';
import { FileInfo } from '../../types';

interface FileListProps {
  files: FileInfo[];
  onRemove: (index: number) => void;
}

const formatIcons: Record<string, string> = {
  pdf: '📄',
  docx: '📝',
  md: '📋',
  html: '🌐',
  txt: '📃'
};

const formatNames: Record<string, string> = {
  pdf: 'PDF 文件',
  docx: 'Word 文档',
  md: 'Markdown',
  html: '网页',
  txt: '纯文本'
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const FileList: React.FC<FileListProps> = ({ files, onRemove }) => {
  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>已选择的文件</h3>
      <ul className="file-list">
        {files.map((file, index) => (
          <li key={index} className="file-item">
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
          </li>
        ))}
      </ul>
    </div>
  );
};

export default FileList;
