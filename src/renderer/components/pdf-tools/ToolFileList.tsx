import React from 'react';
import { Translator } from '../../../i18n';

interface ToolFileListProps {
  t: Translator;
  files: string[];
  onMove?: (index: number, delta: number) => void;
  onRemove: (index: number) => void;
}

/** 已选文件整齐列表：序号 + 文件名 + 可选上移/下移 + 移除 */
const ToolFileList: React.FC<ToolFileListProps> = ({ t, files, onMove, onRemove }) => (
  <ul className="tool-file-list">
    {files.map((file, index) => (
      <li key={`${file}:${index}`} className="tool-file-item">
        <span className="tool-file-index">{index + 1}</span>
        <span className="tool-file-name" title={file}>{file}</span>
        <div className="tool-file-actions">
          {onMove && (
            <>
              <button type="button" className="btn btn-secondary btn-sm"
                disabled={index === 0} onClick={() => onMove(index, -1)}>{t('pdfMoveUp')}</button>
              <button type="button" className="btn btn-secondary btn-sm"
                disabled={index === files.length - 1} onClick={() => onMove(index, 1)}>{t('pdfMoveDown')}</button>
            </>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRemove(index)}>
            {t('remove')}
          </button>
        </div>
      </li>
    ))}
  </ul>
);

export default ToolFileList;
