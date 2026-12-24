import React from 'react';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** PDF 压缩瘦身 */
const CompressPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, compressFile, setCompressFile, compressPreset, setCompressPreset,
    compressNotice, handleCompress } = ctx;
  return (
    <ToolPanelShell
      title={t('pdfCompressTab')}
      desc={t('toolDescCompress')}
      status={compressNotice || undefined}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || !compressFile} onClick={() => void handleCompress()}>
          {t('pdfCompressRun')}
        </button>
      )}
    >
      <FilePickerRow
        t={t}
        file={compressFile}
        onPick={async () => setCompressFile((await pickPdfs(false))[0] || '')}
        onClear={() => setCompressFile('')}
      />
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
