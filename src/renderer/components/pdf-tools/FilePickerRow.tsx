import React from 'react';
import { Translator } from '../../../i18n';
import { File, Upload } from '../Icons';

interface FilePickerRowProps {
  t: Translator;
  file: string;
  onPick: () => Promise<void>;
  /** 已选态展示的附加辅助按钮（如「读取元数据」） */
  extra?: React.ReactNode;
  /** 传入后已选态展示「清除」按钮 */
  onClear?: () => void;
  /** 自定义未选态引导文案 */
  hint?: string;
}

const splitFileName = (filePath: string): string => filePath.split(/[\\/]/).pop() || filePath;
const splitDirName = (filePath: string): string => {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return idx >= 0 ? filePath.slice(0, idx) : '';
};

/** 公共「浅底/虚线文件选择卡」：未选态友好引导，已选态展示图标 + 文件名 + 路径 + 更换/清除 */
const FilePickerRow: React.FC<FilePickerRowProps> = ({ t, file, onPick, extra, onClear, hint }) => {
  if (!file) {
    return (
      <div className="tool-picker-card">
        <div className="tool-picker-empty">
          <Upload />
          <div className="tool-picker-hint">{hint || t('toolEmptyPickHint')}</div>
          <button type="button" className="btn btn-secondary" onClick={() => void onPick()}>
            {t('toolPickFile')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tool-picker-card has-file">
      <div className="tool-picker-file">
        <span className="tool-picker-icon" aria-hidden="true"><File /></span>
        <div className="tool-picker-meta">
          <div className="tool-picker-name" title={file}>{splitFileName(file)}</div>
          <div className="tool-picker-path" title={file}>{splitDirName(file)}</div>
        </div>
        <div className="tool-picker-actions">
          {extra}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onPick()}>
            {t('toolReplace')}
          </button>
          {onClear && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClear}>
              {t('toolClear')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default FilePickerRow;
