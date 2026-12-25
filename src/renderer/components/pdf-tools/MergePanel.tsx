import React from 'react';
import { Upload } from '../Icons';
import ToolPanelShell from './ToolPanelShell';
import ToolFileList from './ToolFileList';
import { PdfToolContext } from './types';

/** 合并多个 PDF（支持排序、移除） */
const MergePanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const {
    t, busy, pickPdfs, mergeFiles, setMergeFiles, move, handleMerge,
    mergeAutoBookmarks, setMergeAutoBookmarks
  } = ctx;
  const addFiles = async () => {
    const picked = await pickPdfs(true);
    if (picked.length > 0) setMergeFiles(prev => [...prev, ...picked]);
  };

  return (
    <ToolPanelShell
      title={t('pdfMergeTab')}
      desc={t('toolDescMerge')}
      status={t('toolSelectedCount', { count: mergeFiles.length })}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || mergeFiles.length < 2} onClick={() => void handleMerge()}>
          {t('pdfMergeRun')}
        </button>
      )}
    >
      {mergeFiles.length === 0 ? (
        <div className="tool-picker-card">
          <div className="tool-picker-empty">
            <Upload />
            <div className="tool-picker-hint">{t('toolEmptyPickHint')}</div>
            <button type="button" className="btn btn-secondary" onClick={() => void addFiles()}>
              {t('pdfSelectFiles')}
            </button>
          </div>
        </div>
      ) : (
        <div className="tool-picker-card has-file">
          <div className="tool-picker-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void addFiles()}>
              {t('pdfSelectFiles')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMergeFiles([])}>
              {t('toolClear')}
            </button>
          </div>
          <ToolFileList
            t={t}
            files={mergeFiles}
            onMove={(index, delta) => move(mergeFiles, index, delta, setMergeFiles)}
            onRemove={index => setMergeFiles(prev => prev.filter((_, i) => i !== index))}
          />
        </div>
      )}
      <label className="inline-field">
        <input
          type="checkbox"
          checked={mergeAutoBookmarks}
          onChange={e => setMergeAutoBookmarks(e.target.checked)}
        />
        {t('pdfMergeAutoBookmarks')}
      </label>
    </ToolPanelShell>
  );
};

export default MergePanel;
