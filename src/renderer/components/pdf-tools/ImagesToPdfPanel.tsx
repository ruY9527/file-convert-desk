import React from 'react';
import { Upload } from '../Icons';
import ToolPanelShell from './ToolPanelShell';
import ToolFileList from './ToolFileList';
import { PdfToolContext } from './types';

/** 图片转 PDF（支持排序、页面模式、边距、质量、自动旋转） */
const ImagesToPdfPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, imagePdfFiles, setImagePdfFiles, move,
    imagePdfPageMode, setImagePdfPageMode, imagePdfMargin, setImagePdfMargin,
    imagePdfAutoRotate, setImagePdfAutoRotate, imagePdfQuality, setImagePdfQuality,
    handleImagesToPdf } = ctx;
  const addImages = async () => {
    if (!window.electronAPI) return;
    const paths = await window.electronAPI.selectFiles();
    const imgs = paths.filter(p => /\.(png|jpe?g|webp)$/i.test(p));
    if (imgs.length > 0) setImagePdfFiles(prev => [...prev, ...imgs]);
  };

  return (
    <ToolPanelShell
      title={t('pdfImagesToPdfTab')}
      desc={t('pdfImagesToPdfHint')}
      status={t('toolSelectedCount', { count: imagePdfFiles.length })}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || imagePdfFiles.length === 0} onClick={() => void handleImagesToPdf()}>
          {t('pdfImagesToPdfRun')}
        </button>
      )}
    >
      {imagePdfFiles.length === 0 ? (
        <div className="tool-picker-card">
          <div className="tool-picker-empty">
            <Upload />
            <div className="tool-picker-hint">{t('pdfImagesToPdfHint')}</div>
            <button type="button" className="btn btn-secondary" onClick={() => void addImages()}>
              {t('pdfImagesToPdfSelect')}
            </button>
          </div>
        </div>
      ) : (
        <div className="tool-picker-card has-file">
          <div className="tool-picker-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void addImages()}>
              {t('pdfImagesToPdfSelect')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setImagePdfFiles([])}>
              {t('toolClear')}
            </button>
          </div>
          <ToolFileList
            t={t}
            files={imagePdfFiles}
            onMove={(index, delta) => move(imagePdfFiles, index, delta, setImagePdfFiles)}
            onRemove={index => setImagePdfFiles(prev => prev.filter((_, i) => i !== index))}
          />
        </div>
      )}
      <div className="tool-field-row">
        <label className="inline-field">
          {t('pdfImagesToPdfPageMode')}
          <select className="select select-sm" style={{ width: 'auto' }} value={imagePdfPageMode} onChange={e => setImagePdfPageMode(e.target.value as 'fit-image' | 'A4' | 'Letter')}>
            <option value="fit-image">{t('pdfImagesToPdfFit')}</option>
            <option value="A4">A4</option>
            <option value="Letter">Letter</option>
          </select>
        </label>
        <label className="inline-field">
          {t('pdfImagesToPdfMargin')}
          <select className="select select-sm" style={{ width: 'auto' }} value={imagePdfMargin} onChange={e => setImagePdfMargin(e.target.value as 'none' | 'narrow' | 'normal')}>
            <option value="none">{t('marginNone')}</option>
            <option value="narrow">{t('marginNarrow')}</option>
            <option value="normal">{t('marginNormal')}</option>
          </select>
        </label>
        <label className="inline-field">
          {t('pdfImagesToPdfQuality')}
          <input className="input input-sm" type="number" min={60} max={100} value={imagePdfQuality}
            onChange={e => setImagePdfQuality(Number(e.target.value))}
            style={{ width: '70px' }} />
        </label>
        <label className="inline-field">
          <input type="checkbox" checked={imagePdfAutoRotate} onChange={e => setImagePdfAutoRotate(e.target.checked)} />
          {t('pdfImagesToPdfAutoRotate')}
        </label>
      </div>
    </ToolPanelShell>
  );
};

export default ImagesToPdfPanel;
