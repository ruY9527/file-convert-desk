import React from 'react';
import FilePickerRow from './FilePickerRow';
import { PdfToolContext } from './types';

/** N-up 多页拼版 */
const NUpPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, nUpFile, setNUpFile, nUpPerSheet, setNUpPerSheet, handleNUp } = ctx;
  return (
    <div>
      <div className="settings-title">{t('pdfNUpTitle')}</div>
      <FilePickerRow t={t} file={nUpFile} onPick={async () => setNUpFile((await pickPdfs(false))[0] || '')} />
      <div className="settings-group" style={{ margin: '10px 0' }}>
        {([2, 4] as const).map(n => (
          <button key={n} type="button"
            className={`segment-btn ${nUpPerSheet === n ? 'active' : ''}`}
            onClick={() => setNUpPerSheet(n)}>{n}-up</button>
        ))}
      </div>
      <button type="button" className="btn btn-primary" disabled={busy || !nUpFile} onClick={() => void handleNUp()}>
        {t('pdfNUpRun')}
      </button>
    </div>
  );
};

export default NUpPanel;
