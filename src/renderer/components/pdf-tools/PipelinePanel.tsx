import React from 'react';
import { PdfToolContext } from './types';

/** 串联流水线：合并 → 水印 → 加密 */
const PipelinePanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, mergeFiles, setMergeFiles, watermark, setWatermark,
    pipelinePassword, setPipelinePassword, handlePipeline } = ctx;
  return (
    <div>
      <div style={{ fontSize: '13px', marginBottom: '10px', color: 'var(--text-secondary)' }}>{t('pdfPipelineHint')}</div>
      <div className="settings-group" style={{ marginBottom: '10px' }}>
        <button type="button" className="btn btn-secondary" onClick={async () => {
          const picked = await pickPdfs(true);
          if (picked.length > 0) setMergeFiles(prev => [...prev, ...picked]);
        }}>{t('pdfSelectFiles')}</button>
        {mergeFiles.length > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMergeFiles([])}>{t('remove')}</button>
        )}
      </div>
      {mergeFiles.length > 0 && (
        <ul style={{ margin: '8px 0', paddingLeft: '18px', fontSize: '12px', wordBreak: 'break-all' }}>
          {mergeFiles.map((file, i) => <li key={`${file}:${i}`}>{file}</li>)}
        </ul>
      )}
      <label style={{ display: 'block', fontSize: '12px', marginBottom: '8px' }}>
        {t('pdfWatermarkText')}
        <input className="input" type="text" value={watermark.text} onChange={e => setWatermark(prev => ({ ...prev, text: e.target.value }))}
          placeholder={t('pdfPipelineOptional')}
          style={{ marginTop: '4px' }} />
      </label>
      <label style={{ display: 'block', fontSize: '12px', marginBottom: '10px' }}>
        {t('pdfEncryptPassword')}
        <input className="input" type="password" value={pipelinePassword} onChange={e => setPipelinePassword(e.target.value)}
          placeholder={t('pdfPipelineOptional')}
          style={{ marginTop: '4px' }} />
      </label>
      <button type="button" className="btn btn-primary" disabled={busy || mergeFiles.length < 2} onClick={() => void handlePipeline()}>
        {t('pdfPipelineRun')}
      </button>
    </div>
  );
};

export default PipelinePanel;
