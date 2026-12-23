import React from 'react';
import FilePickerRow from './FilePickerRow';
import { PdfToolContext } from './types';

/** 按页码范围提取/拆分 PDF */
const SplitPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, splitFile, setSplitFile, rangeInput, setRangeInput, splitMode, setSplitMode, handleSplit } = ctx;
  return (
    <div>
      <FilePickerRow t={t} file={splitFile} onPick={async () => setSplitFile((await pickPdfs(false))[0] || '')} />
      <input
        className="input"
        type="text" value={rangeInput} onChange={e => setRangeInput(e.target.value)}
        placeholder={t('pdfRangeLabel')}
        style={{ marginBottom: '10px' }}
      />
      <div className="settings-group" style={{ marginBottom: '10px' }}>
        {(['extract-single', 'split-multiple'] as const).map(mode => (
          <button key={mode} type="button"
            className={`segment-btn ${splitMode === mode ? 'active' : ''}`}
            onClick={() => setSplitMode(mode)}>
            {t(mode === 'extract-single' ? 'pdfSplitModeExtract' : 'pdfSplitModeMultiple')}
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-primary" disabled={busy || !splitFile} onClick={() => void handleSplit()}>
        {t('pdfSplitRun')}
      </button>
    </div>
  );
};

export default SplitPanel;
