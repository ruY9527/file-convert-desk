import React from 'react';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** PDF 转图片（PNG/JPG、缩放、质量、输出模式、页码范围） */
const ToImagesPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, imagesFile, setImagesFile, imageFormat, setImageFormat,
    imageScale, setImageScale, imageQuality, setImageQuality, imageMode, setImageMode,
    rangeInput, setRangeInput, handleToImages } = ctx;
  return (
    <ToolPanelShell
      title={t('pdfToImagesTab')}
      desc={t('toolDescToImages')}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || !imagesFile} onClick={() => void handleToImages()}>
          {t('pdfToImagesRun')}
        </button>
      )}
    >
      <FilePickerRow
        t={t}
        file={imagesFile}
        onPick={async () => setImagesFile((await pickPdfs(false))[0] || '')}
        onClear={() => setImagesFile('')}
      />
      <div className="tool-field-row">
        <label className="inline-field">
          {t('pdfToImagesFormat')}
          <select className="select select-sm" style={{ width: 'auto' }} value={imageFormat} onChange={e => setImageFormat(e.target.value as 'png' | 'jpg')}>
            <option value="png">PNG</option>
            <option value="jpg">JPG</option>
          </select>
        </label>
        <label className="inline-field">
          {t('pdfToImagesScale')}
          <select className="select select-sm" style={{ width: 'auto' }} value={imageScale} onChange={e => setImageScale(Number(e.target.value) as 1.5 | 2 | 3)}>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
            <option value={3}>3x</option>
          </select>
        </label>
        {imageFormat === 'jpg' && (
          <label className="inline-field">
            {t('pdfToImagesQuality')}
            <input className="input input-sm" type="number" min={60} max={100} value={imageQuality}
              onChange={e => setImageQuality(Number(e.target.value))}
              style={{ width: '70px' }} />
          </label>
        )}
      </div>
      <div className="settings-group">
        {(['files', 'zip', 'long-image'] as const).map(mode => (
          <button key={mode} type="button"
            className={`segment-btn ${imageMode === mode ? 'active' : ''}`}
            onClick={() => setImageMode(mode)}>
            {t(mode === 'files' ? 'pdfToImagesModeFiles' : mode === 'zip' ? 'pdfToImagesModeZip' : 'pdfToImagesModeLong')}
          </button>
        ))}
      </div>
      <div className="tool-field-row">
        <label style={{ flex: 1, minWidth: '240px' }}>
          {t('pdfRangeLabel')}
          <input className="input" type="text" value={rangeInput} onChange={e => setRangeInput(e.target.value)} />
        </label>
      </div>
    </ToolPanelShell>
  );
};

export default ToImagesPanel;
