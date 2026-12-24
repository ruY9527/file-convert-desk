import React from 'react';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** N-up 多页拼版 */
const NUpPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, nUpFile, setNUpFile, nUpPerSheet, setNUpPerSheet, handleNUp } = ctx;
  return (
    <ToolPanelShell
      title={t('pdfNUpTitle')}
      desc={t('toolDescNUp')}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || !nUpFile} onClick={() => void handleNUp()}>
          {t('pdfNUpRun')}
        </button>
      )}
    >
      <FilePickerRow
        t={t}
        file={nUpFile}
        onPick={async () => setNUpFile((await pickPdfs(false))[0] || '')}
        onClear={() => setNUpFile('')}
      />
      <div className="settings-group">
        {([2, 4] as const).map(n => (
          <button key={n} type="button"
            className={`segment-btn ${nUpPerSheet === n ? 'active' : ''}`}
            onClick={() => setNUpPerSheet(n)}>{n}-up</button>
        ))}
      </div>
    </ToolPanelShell>
  );
};

export default NUpPanel;
