import React from 'react';
import FilePickerRow from './FilePickerRow';
import BatchModeBar from './BatchModeBar';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** PDF 压缩瘦身（v3.4 支持多选批量） */
const CompressPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, compressFile, setCompressFile, compressPreset, setCompressPreset,
    compressNotice, handleCompress, batchMode, setBatchMode, batchFiles, setBatchFiles,
    batchOutputDir, pickBatchOutputDir, runBatchTool, batchSummary } = ctx;
  const isBatch = batchMode.compress;
  const files = batchFiles.compress;
  return (
    <ToolPanelShell
      title={t('pdfCompressTab')}
      desc={t('toolDescCompress')}
      status={isBatch ? (batchSummary || undefined) : (compressNotice || undefined)}
      actions={(
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || (isBatch ? files.length === 0 || !batchOutputDir : !compressFile)}
          onClick={() => void (isBatch
            ? runBatchTool('compress', { preset: compressPreset })
            : handleCompress())}
        >
          {t('pdfCompressRun')}
        </button>
      )}
    >
      <BatchModeBar
        t={t} tool="compress" enabled={isBatch} onToggle={on => setBatchMode('compress', on)}
        files={files}
        onPickFiles={async () => {
          const picked = await pickPdfs(true);
          if (picked.length > 0) setBatchFiles('compress', [...files, ...picked]);
        }}
        onRemoveFile={index => setBatchFiles('compress', files.filter((_, i) => i !== index))}
        outputDir={batchOutputDir} onPickOutputDir={pickBatchOutputDir} summary={batchSummary}
      />
      {!isBatch && (
        <FilePickerRow
          t={t}
          file={compressFile}
          onPick={async () => setCompressFile((await pickPdfs(false))[0] || '')}
          onClear={() => setCompressFile('')}
        />
      )}
      <div className="settings-group">
        {(['light', 'balanced', 'extreme'] as const).map(preset => (
          <button key={preset} type="button"
            className={`segment-btn ${compressPreset === preset ? 'active' : ''}`}
            onClick={() => setCompressPreset(preset)}>
            {t(preset === 'light' ? 'pdfCompressLight' : preset === 'balanced' ? 'pdfCompressBalanced' : 'pdfCompressExtreme')}
          </button>
        ))}
      </div>
      <div className="tool-panel-desc">{t('pdfCompressHint')}</div>
    </ToolPanelShell>
  );
};

export default CompressPanel;
