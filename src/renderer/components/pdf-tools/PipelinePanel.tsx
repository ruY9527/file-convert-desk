import React from 'react';
import { Upload } from '../Icons';
import ToolPanelShell from './ToolPanelShell';
import ToolFileList from './ToolFileList';
import { PdfToolContext } from './types';

/** 串联流水线：合并 → 水印 → 加密 */
const PipelinePanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, mergeFiles, setMergeFiles, watermark, setWatermark,
    pipelinePassword, setPipelinePassword, handlePipeline } = ctx;
  const addFiles = async () => {
    const picked = await pickPdfs(true);
    if (picked.length > 0) setMergeFiles(prev => [...prev, ...picked]);
  };

  return (
    <ToolPanelShell
      title={t('pdfPipelineTab')}
      desc={t('toolDescPipeline')}
      status={t('toolSelectedCount', { count: mergeFiles.length })}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || mergeFiles.length < 2} onClick={() => void handlePipeline()}>
          {t('pdfPipelineRun')}
        </button>
      )}
    >
      {mergeFiles.length === 0 ? (
        <div className="tool-picker-card">
          <div className="tool-picker-empty">
            <Upload />
            <div className="tool-picker-hint">{t('pdfPipelineHint')}</div>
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
            onRemove={index => setMergeFiles(prev => prev.filter((_, i) => i !== index))}
          />
        </div>
      )}
      <div className="tool-field-row">
        <label style={{ flex: 1, minWidth: '220px' }}>
          {t('pdfWatermarkText')}
          <input className="input" type="text" value={watermark.text} onChange={e => setWatermark(prev => ({ ...prev, text: e.target.value }))}
            placeholder={t('pdfPipelineOptional')} />
        </label>
        <label style={{ flex: 1, minWidth: '220px' }}>
          {t('pdfEncryptPassword')}
          <input className="input" type="password" value={pipelinePassword} onChange={e => setPipelinePassword(e.target.value)}
            placeholder={t('pdfPipelineOptional')} />
        </label>
      </div>
    </ToolPanelShell>
  );
};

export default PipelinePanel;
