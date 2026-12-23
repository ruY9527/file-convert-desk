import React from 'react';
import FilePickerRow from './FilePickerRow';
import { PdfToolContext } from './types';

/** PDF 压缩瘦身 */
const CompressPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, compressFile, setCompressFile, compressPreset, setCompressPreset,
    compressNotice, handleCompress } = ctx;
  return (
    <div>
      <FilePickerRow t={t} file={compressFile} onPick={async () => setCompressFile((await pickPdfs(false))[0] || '')} />
      <div className="settings-group" style={{ marginBottom: '10px' }}>
        {(['light', 'balanced', 'extreme'] as const).map(preset => (
          <button key={preset} type="button"
            className={`segment-btn ${compressPreset === preset ? 'active' : ''}`}
            onClick={() => setCompressPreset(preset)}>
            {t(preset === 'light' ? 'pdfCompressLight' : preset === 'balanced' ? 'pdfCompressBalanced' : 'pdfCompressExtreme')}
          </button>
        ))}
      </div>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>{t('pdfCompressHint')}</div>
      <button type="button" className="btn btn-primary" disabled={busy || !compressFile} onClick={() => void handleCompress()}>
        {t('pdfCompressRun')}
      </button>
      {compressNotice && <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '10px' }}>{compressNotice}</div>}
    </div>
  );
};

export default CompressPanel;
