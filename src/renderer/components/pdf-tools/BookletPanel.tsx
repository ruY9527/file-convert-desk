import React from 'react';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** v3.7 阶段 1：双页对开切分与骑马钉小册子拼版 */
const BookletPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const {
    t, busy, pickPdfs,
    bookletFile, setBookletFile,
    bookletMode, setBookletMode,
    splitDirection, setSplitDirection,
    splitRatio, setSplitRatio,
    splitReadingOrder, setSplitReadingOrder,
    keepFirstSingle, setKeepFirstSingle,
    keepLastSingle, setKeepLastSingle,
    bookletSheetSize, setBookletSheetSize,
    bookletBinding, setBookletBinding,
    handleBooklet
  } = ctx;

  const setRatio = (raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    setSplitRatio(Math.min(0.65, Math.max(0.35, Math.round(num * 100) / 100)));
  };

  return (
    <ToolPanelShell
      title={t('pdfBookletTab')}
      desc={t('toolDescBooklet')}
      actions={(
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !bookletFile}
          onClick={() => void handleBooklet()}
        >
          {t('pdfBookletRun')}
        </button>
      )}
    >
      <FilePickerRow
        t={t}
        file={bookletFile}
        onPick={async () => setBookletFile((await pickPdfs(false))[0] || '')}
        onClear={() => setBookletFile('')}
      />

      <div className="settings-group" style={{ marginTop: 12 }}>
        <button
          type="button"
          className={`segment-btn ${bookletMode === 'split' ? 'active' : ''}`}
          onClick={() => setBookletMode('split')}
        >{t('pdfBookletModeSplit')}</button>
        <button
          type="button"
          className={`segment-btn ${bookletMode === 'impose' ? 'active' : ''}`}
          onClick={() => setBookletMode('impose')}
        >{t('pdfBookletModeImpose')}</button>
      </div>

      {bookletMode === 'split' ? (
        <>
          <p className="tool-desc" style={{ marginTop: 10 }}>{t('pdfBookletSplitHint')}</p>
          <div className="tool-field-row" style={{ marginTop: 10, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('pdfBookletDirection')}</span>
            <button
              type="button"
              className={`segment-btn ${splitDirection === 'horizontal' ? 'active' : ''}`}
              onClick={() => setSplitDirection('horizontal')}
            >{t('pdfBookletHorizontal')}</button>
            <button
              type="button"
              className={`segment-btn ${splitDirection === 'vertical' ? 'active' : ''}`}
              onClick={() => setSplitDirection('vertical')}
            >{t('pdfBookletVertical')}</button>
          </div>
          <div className="tool-field-row" style={{ marginTop: 10, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('pdfBookletReadingOrder')}</span>
            <button
              type="button"
              className={`segment-btn ${splitReadingOrder === 'ltr' ? 'active' : ''}`}
              onClick={() => setSplitReadingOrder('ltr')}
            >{t('pdfBookletLtr')}</button>
            <button
              type="button"
              className={`segment-btn ${splitReadingOrder === 'rtl' ? 'active' : ''}`}
              onClick={() => setSplitReadingOrder('rtl')}
            >{t('pdfBookletRtl')}</button>
          </div>
          <label className="inline-field" style={{ marginTop: 10 }}>
            {t('pdfBookletRatio')}
            <input
              type="number"
              className="input input-sm"
              style={{ width: 96 }}
              min={0.35}
              max={0.65}
              step={0.05}
              value={splitRatio}
              onChange={e => setRatio(e.target.value)}
            />
          </label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
            <label className="inline-field">
              <input
                type="checkbox"
                checked={keepFirstSingle}
                onChange={e => setKeepFirstSingle(e.target.checked)}
              />
              {t('pdfBookletKeepFirst')}
            </label>
            <label className="inline-field">
              <input
                type="checkbox"
                checked={keepLastSingle}
                onChange={e => setKeepLastSingle(e.target.checked)}
              />
              {t('pdfBookletKeepLast')}
            </label>
          </div>
        </>
      ) : (
        <>
          <p className="tool-desc" style={{ marginTop: 10 }}>{t('pdfBookletImposeHint')}</p>
          <div className="tool-field-row" style={{ marginTop: 10, alignItems: 'center' }}>
            <label className="inline-field">
              {t('pdfBookletSheetSize')}
              <select
                className="select select-sm"
                style={{ width: 'auto' }}
                value={bookletSheetSize}
                onChange={e => setBookletSheetSize(e.target.value as 'A4' | 'Letter')}
              >
                <option value="A4">A4</option>
                <option value="Letter">Letter</option>
              </select>
            </label>
          </div>
          <div className="tool-field-row" style={{ marginTop: 10, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('pdfBookletBinding')}</span>
            <button
              type="button"
              className={`segment-btn ${bookletBinding === 'left' ? 'active' : ''}`}
              onClick={() => setBookletBinding('left')}
            >{t('pdfBookletBindingLeft')}</button>
            <button
              type="button"
              className={`segment-btn ${bookletBinding === 'right' ? 'active' : ''}`}
              onClick={() => setBookletBinding('right')}
            >{t('pdfBookletBindingRight')}</button>
          </div>
        </>
      )}
    </ToolPanelShell>
  );
};

export default BookletPanel;
