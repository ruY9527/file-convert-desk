import React from 'react';
import FilePickerRow from './FilePickerRow';
import BatchModeBar from './BatchModeBar';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** 添加页码（v3.4 支持多选批量） */
const PageNumbersPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, pageNumFile, setPageNumFile, pageNumPosition, setPageNumPosition,
    pageNumFormat, setPageNumFormat, pageNumSkipFirst, setPageNumSkipFirst, handleAddPageNumbers,
    batchMode, setBatchMode, batchFiles, setBatchFiles, batchOutputDir, pickBatchOutputDir,
    runBatchTool, batchSummary } = ctx;
  const isBatch = batchMode['page-numbers'];
  const files = batchFiles['page-numbers'];
  const params = {
    position: pageNumPosition, format: pageNumFormat, skipFirstPage: pageNumSkipFirst
  };
  return (
    <ToolPanelShell
      title={t('pdfPageNumbersTitle')}
      desc={t('toolDescPageNumbers')}
      actions={(
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || (isBatch ? files.length === 0 || !batchOutputDir : !pageNumFile)}
          onClick={() => void (isBatch ? runBatchTool('page-numbers', params) : handleAddPageNumbers())}
        >
          {t('pdfPageNumbersRun')}
        </button>
      )}
    >
      <BatchModeBar
        t={t} tool="page-numbers" enabled={isBatch} onToggle={on => setBatchMode('page-numbers', on)}
        files={files}
        onPickFiles={async () => {
          const picked = await pickPdfs(true);
          if (picked.length > 0) setBatchFiles('page-numbers', [...files, ...picked]);
        }}
        onRemoveFile={index => setBatchFiles('page-numbers', files.filter((_, i) => i !== index))}
        outputDir={batchOutputDir} onPickOutputDir={pickBatchOutputDir} summary={batchSummary}
      />
      {!isBatch && (
        <FilePickerRow
          t={t}
          file={pageNumFile}
          onPick={async () => setPageNumFile((await pickPdfs(false))[0] || '')}
          onClear={() => setPageNumFile('')}
        />
      )}
      <div className="tool-field-row">
        <label className="inline-field">
          {t('pdfPageNumbersPosition')}
          <select className="select select-sm" style={{ width: 'auto' }} value={pageNumPosition} onChange={e => setPageNumPosition(e.target.value as typeof pageNumPosition)}>
            <option value="bottom-center">{t('pdfPagePosBottomCenter')}</option>
            <option value="bottom-right">{t('pdfPagePosBottomRight')}</option>
            <option value="top-right">{t('pdfPagePosTopRight')}</option>
          </select>
        </label>
        <label className="inline-field">
          {t('pdfPageNumbersFormat')}
          <select className="select select-sm" style={{ width: 'auto' }} value={pageNumFormat} onChange={e => setPageNumFormat(e.target.value as typeof pageNumFormat)}>
            <option value="1">1</option>
            <option value="1 / N">1 / N</option>
            <option value="Page 1">Page 1</option>
          </select>
        </label>
        <label className="inline-field">
          <input type="checkbox" checked={pageNumSkipFirst} onChange={e => setPageNumSkipFirst(e.target.checked)} />
          {t('pdfPageNumbersSkipFirst')}
        </label>
      </div>
    </ToolPanelShell>
  );
};

export default PageNumbersPanel;
