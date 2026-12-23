import React from 'react';
import FilePickerRow from './FilePickerRow';
import { PdfToolContext } from './types';

/** 添加文字水印 */
const WatermarkPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, watermarkFile, setWatermarkFile, watermark, setWatermark, handleWatermark } = ctx;
  return (
    <div>
      <FilePickerRow t={t} file={watermarkFile} onPick={async () => setWatermarkFile((await pickPdfs(false))[0] || '')} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
        <label style={{ flex: 1, minWidth: '200px', fontSize: '12px' }}>
          {t('pdfWatermarkText')}
          <input className="input" type="text" value={watermark.text} onChange={e => setWatermark(prev => ({ ...prev, text: e.target.value }))}
            style={{ marginTop: '4px' }} />
        </label>
        <label style={{ fontSize: '12px' }}>
          {t('pdfWatermarkFontSize')}
          <input className="input input-sm" type="number" min={8} max={120} value={watermark.fontSize}
            onChange={e => setWatermark(prev => ({ ...prev, fontSize: Number(e.target.value) }))}
            style={{ width: '80px', marginLeft: '6px' }} />
        </label>
        <label style={{ fontSize: '12px' }}>
          {t('pdfWatermarkOpacity')}
          <input className="input input-sm" type="number" min={0.05} max={1} step={0.05} value={watermark.opacity}
            onChange={e => setWatermark(prev => ({ ...prev, opacity: Number(e.target.value) }))}
            style={{ width: '80px', marginLeft: '6px' }} />
        </label>
        <label style={{ fontSize: '12px' }}>
          {t('pdfWatermarkColor')}
          <input type="color" value={watermark.color}
            onChange={e => setWatermark(prev => ({ ...prev, color: e.target.value }))}
            style={{ marginLeft: '6px', verticalAlign: 'middle' }} />
        </label>
        <label style={{ fontSize: '12px' }}>
          {t('pdfWatermarkRotate')}
          <input className="input input-sm" type="number" min={-90} max={90} value={watermark.rotate}
            onChange={e => setWatermark(prev => ({ ...prev, rotate: Number(e.target.value) }))}
            style={{ width: '70px', marginLeft: '6px' }} />
        </label>
      </div>
      <div className="settings-group" style={{ marginBottom: '10px' }}>
        {(['center', 'tile'] as const).map(layout => (
          <button key={layout} type="button"
            className={`segment-btn ${watermark.layout === layout ? 'active' : ''}`}
            onClick={() => setWatermark(prev => ({ ...prev, layout }))}>
            {t(layout === 'center' ? 'pdfWatermarkLayoutCenter' : 'pdfWatermarkLayoutTile')}
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-primary" disabled={busy || !watermarkFile || !watermark.text.trim()} onClick={() => void handleWatermark()}>
        {t('pdfWatermarkRun')}
      </button>
    </div>
  );
};

export default WatermarkPanel;
