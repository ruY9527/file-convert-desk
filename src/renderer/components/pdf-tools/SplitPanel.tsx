import React from 'react';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** 按页码范围提取/拆分 PDF */
const SplitPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, splitFile, setSplitFile, rangeInput, setRangeInput, splitMode, setSplitMode, handleSplit } = ctx;
  return (
    <ToolPanelShell
      title={t('pdfSplitTab')}
      desc={t('toolDescSplit')}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || !splitFile} onClick={() => void handleSplit()}>
          {t('pdfSplitRun')}
        </button>
      )}
    >
      <FilePickerRow
        t={t}
        file={splitFile}
        onPick={async () => setSplitFile((await pickPdfs(false))[0] || '')}
        onClear={() => setSplitFile('')}
      />
      <div className="tool-field-row">
        <label style={{ flex: 1, minWidth: '240px' }}>
          {t('pdfRangeLabel')}
          <input className="input" type="text" value={rangeInput} onChange={e => setRangeInput(e.target.value)} />
        </label>
      </div>
      <div className="settings-group">
        {(['extract-single', 'split-multiple'] as const).map(mode => (
          <button key={mode} type="button"
            className={`segment-btn ${splitMode === mode ? 'active' : ''}`}
            onClick={() => setSplitMode(mode)}>
            {t(mode === 'extract-single' ? 'pdfSplitModeExtract' : 'pdfSplitModeMultiple')}
          </button>
        ))}
      </div>
    </ToolPanelShell>
  );
};

export default SplitPanel;
