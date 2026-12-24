import React from 'react';
import FilePickerRow from './FilePickerRow';
import BatchModeBar from './BatchModeBar';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** 添加文字水印（v3.4 支持多选批量） */
const WatermarkPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, watermarkFile, setWatermarkFile, watermark, setWatermark,
    handleWatermark, batchMode, setBatchMode, batchFiles, setBatchFiles, batchOutputDir,
    pickBatchOutputDir, runBatchTool, batchSummary } = ctx;
  const isBatch = batchMode.watermark;
  const files = batchFiles.watermark;
  return (
    <ToolPanelShell
      title={t('pdfWatermarkTab')}
      desc={t('toolDescWatermark')}
      actions={(
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !watermark.text.trim() || (isBatch ? files.length === 0 || !batchOutputDir : !watermarkFile)}
          onClick={() => void (isBatch
            ? runBatchTool('watermark', { ...watermark })
            : handleWatermark())}
        >
          {t('pdfWatermarkRun')}
        </button>
      )}
    >
      <BatchModeBar
        t={t} tool="watermark" enabled={isBatch} onToggle={on => setBatchMode('watermark', on)}
        files={files}
        onPickFiles={async () => {
          const picked = await pickPdfs(true);
          if (picked.length > 0) setBatchFiles('watermark', [...files, ...picked]);
        }}
        onRemoveFile={index => setBatchFiles('watermark', files.filter((_, i) => i !== index))}
        outputDir={batchOutputDir} onPickOutputDir={pickBatchOutputDir} summary={batchSummary}
      />
      {!isBatch && (
        <FilePickerRow
          t={t}
          file={watermarkFile}
          onPick={async () => setWatermarkFile((await pickPdfs(false))[0] || '')}
          onClear={() => setWatermarkFile('')}
        />
      )}
      <div className="tool-field-row">
        <label style={{ flex: 1, minWidth: '200px' }}>
          {t('pdfWatermarkText')}
          <input className="input" type="text" value={watermark.text} onChange={e => setWatermark(prev => ({ ...prev, text: e.target.value }))} />
        </label>
        <label className="inline-field">
          {t('pdfWatermarkFontSize')}
          <input className="input input-sm" type="number" min={8} max={120} value={watermark.fontSize}
            onChange={e => setWatermark(prev => ({ ...prev, fontSize: Number(e.target.value) }))}
            style={{ width: '80px' }} />
        </label>
        <label className="inline-field">
          {t('pdfWatermarkOpacity')}
          <input className="input input-sm" type="number" min={0.05} max={1} step={0.05} value={watermark.opacity}
            onChange={e => setWatermark(prev => ({ ...prev, opacity: Number(e.target.value) }))}
            style={{ width: '80px' }} />
        </label>
        <label className="inline-field">
          {t('pdfWatermarkColor')}
          <input type="color" value={watermark.color}
            onChange={e => setWatermark(prev => ({ ...prev, color: e.target.value }))} />
        </label>
        <label className="inline-field">
          {t('pdfWatermarkRotate')}
          <input className="input input-sm" type="number" min={-90} max={90} value={watermark.rotate}
            onChange={e => setWatermark(prev => ({ ...prev, rotate: Number(e.target.value) }))}
            style={{ width: '70px' }} />
        </label>
      </div>
      <div className="settings-group">
        {(['center', 'tile'] as const).map(layout => (
          <button key={layout} type="button"
            className={`segment-btn ${watermark.layout === layout ? 'active' : ''}`}
            onClick={() => setWatermark(prev => ({ ...prev, layout }))}>
            {t(layout === 'center' ? 'pdfWatermarkLayoutCenter' : 'pdfWatermarkLayoutTile')}
          </button>
        ))}
      </div>
    </ToolPanelShell>
  );
};

export default WatermarkPanel;
