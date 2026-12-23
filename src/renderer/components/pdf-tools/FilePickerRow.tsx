import React from 'react';
import { Translator } from '../../../i18n';

interface FilePickerRowProps {
  t: Translator;
  file: string;
  onPick: () => Promise<void>;
  extra?: React.ReactNode;
  marginBottom?: number;
}

/** 公共「选择单个 PDF + 路径展示」行，消除各面板重复的选文件 JSX */
const FilePickerRow: React.FC<FilePickerRowProps> = ({ t, file, onPick, extra, marginBottom = 10 }) => (
  <div style={{ marginBottom, display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
    <button type="button" className="btn btn-secondary" onClick={() => void onPick()}>{t('pdfSelectSingle')}</button>
    {extra}
    {file && <div style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all' }}>{file}</div>}
  </div>
);

export default FilePickerRow;
