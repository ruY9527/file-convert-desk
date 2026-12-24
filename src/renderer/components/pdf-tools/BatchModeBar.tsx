import React from 'react';
import { Translator } from '../../../i18n';
import { Plus, FolderOpen } from '../Icons';
import ToolFileList from './ToolFileList';
import { PdfBatchTool } from './types';

interface BatchModeBarProps {
  t: Translator;
  tool: PdfBatchTool;
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  files: string[];
  onPickFiles: () => Promise<void>;
  onRemoveFile: (index: number) => void;
  outputDir: string;
  onPickOutputDir: () => Promise<void>;
  summary?: string | null;
}

/** v3.4 阶段 2：高频 PDF 工具统一批量选择栏（多选文件 + 输出目录 + 失败隔离摘要） */
const BatchModeBar: React.FC<BatchModeBarProps> = ({
  t, enabled, onToggle, files, onPickFiles, onRemoveFile, outputDir, onPickOutputDir, summary
}) => (
  <div className="pdf-batch-bar">
    <label className="inline-field pdf-batch-toggle">
      <input type="checkbox" checked={enabled} onChange={e => onToggle(e.target.checked)} />
      {t('pdfBatchMode')}
    </label>
    {enabled && (
      <>
        <div className="tool-panel-desc">{t('pdfBatchHint')}</div>
        <div className="tool-picker-card">
          <div className="tool-picker-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onPickFiles()}>
              <Plus /> {t('pdfSelectFiles')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onPickOutputDir()}>
              <FolderOpen /> {t('pdfBatchSelectDir')}
            </button>
          </div>
          {outputDir && <div className="tool-file-name" title={outputDir}>{outputDir}</div>}
          {files.length > 0 && (
            <ToolFileList t={t} files={files} onRemove={onRemoveFile} />
          )}
        </div>
        {summary && <div className="tool-panel-desc">{summary}</div>}
      </>
    )}
  </div>
);

export default BatchModeBar;
