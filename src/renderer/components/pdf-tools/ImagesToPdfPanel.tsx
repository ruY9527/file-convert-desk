import React from 'react';
import { PdfToolContext } from './types';

/** 图片转 PDF（支持排序、页面模式、边距、质量、自动旋转） */
const ImagesToPdfPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, imagePdfFiles, setImagePdfFiles, move,
    imagePdfPageMode, setImagePdfPageMode, imagePdfMargin, setImagePdfMargin,
    imagePdfAutoRotate, setImagePdfAutoRotate, imagePdfQuality, setImagePdfQuality,
    handleImagesToPdf } = ctx;
  return (
    <div>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>{t('pdfImagesToPdfHint')}</div>
      <button type="button" className="btn btn-secondary" onClick={async () => {
        if (!window.electronAPI) return;
        const paths = await window.electronAPI.selectFiles();
        const imgs = paths.filter(p => /\.(png|jpe?g|webp)$/i.test(p));
        if (imgs.length > 0) setImagePdfFiles(prev => [...prev, ...imgs]);
      }}>{t('pdfImagesToPdfSelect')}</button>
      {imagePdfFiles.length > 0 && (
        <ul style={{ margin: '12px 0', paddingLeft: '18px', fontSize: '13px' }}>
          {imagePdfFiles.map((file, index) => (
            <li key={`${file}:${index}`} style={{ marginBottom: '6px', wordBreak: 'break-all' }}>
              {file}
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '8px' }}
                disabled={index === 0} onClick={() => move(imagePdfFiles, index, -1, setImagePdfFiles)}>{t('pdfMoveUp')}</button>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '4px' }}
                disabled={index === imagePdfFiles.length - 1} onClick={() => move(imagePdfFiles, index, 1, setImagePdfFiles)}>{t('pdfMoveDown')}</button>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '4px' }}
                onClick={() => setImagePdfFiles(prev => prev.filter((_, i) => i !== index))}>{t('remove')}</button>
            </li>
          ))}
        </ul>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', marginBottom: '10px', fontSize: '12px' }}>
        <label>
          {t('pdfImagesToPdfPageMode')}
          <select className="select select-sm" style={{ width: 'auto', marginLeft: '6px' }} value={imagePdfPageMode} onChange={e => setImagePdfPageMode(e.target.value as 'fit-image' | 'A4' | 'Letter')}>
            <option value="fit-image">{t('pdfImagesToPdfFit')}</option>
            <option value="A4">A4</option>
            <option value="Letter">Letter</option>
          </select>
        </label>
        <label>
          {t('pdfImagesToPdfMargin')}
          <select className="select select-sm" style={{ width: 'auto', marginLeft: '6px' }} value={imagePdfMargin} onChange={e => setImagePdfMargin(e.target.value as 'none' | 'narrow' | 'normal')}>
            <option value="none">{t('marginNone')}</option>
            <option value="narrow">{t('marginNarrow')}</option>
            <option value="normal">{t('marginNormal')}</option>
          </select>
        </label>
        <label>
          {t('pdfImagesToPdfQuality')}
          <input className="input input-sm" type="number" min={60} max={100} value={imagePdfQuality}
            onChange={e => setImagePdfQuality(Number(e.target.value))}
            style={{ width: '70px', marginLeft: '6px' }} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <input type="checkbox" checked={imagePdfAutoRotate} onChange={e => setImagePdfAutoRotate(e.target.checked)} />
          {t('pdfImagesToPdfAutoRotate')}
        </label>
      </div>
      <button type="button" className="btn btn-primary" disabled={busy || imagePdfFiles.length === 0} onClick={() => void handleImagesToPdf()}>
        {t('pdfImagesToPdfRun')}
      </button>
    </div>
  );
};

export default ImagesToPdfPanel;
