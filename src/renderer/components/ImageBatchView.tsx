import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { ImageBatchTargetFormat, ImageWatermarkPosition } from '../../converter/image-batch';
import { formatBytes } from '../utils/file';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';
import ToolFileList from './pdf-tools/ToolFileList';

/** v3.6 阶段 3：批量图片精修（缩放、压缩、水印与隐私去 EXIF/GPS） */
const ImageBatchView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<string[]>(() =>
    (externalPaths || []).filter(p => /\.(png|jpe?g|webp|bmp)$/i.test(p))
  );
  // v3.7 阶段 3：「继续处理」预填（含组件已挂载时再次接力）
  useEffect(() => {
    if (!externalPaths || externalPaths.length === 0) return;
    const imgs = externalPaths.filter(p => /\.(png|jpe?g|webp|bmp)$/i.test(p));
    if (imgs.length > 0) setFiles(prev => Array.from(new Set([...prev, ...imgs])));
  }, [externalPaths]);
  const [targetFormat, setTargetFormat] = useState<ImageBatchTargetFormat>('keep');
  const [quality, setQuality] = useState(85);
  const [maxWidth, setMaxWidth] = useState('');
  const [maxHeight, setMaxHeight] = useState('');
  const [watermarkText, setWatermarkText] = useState('');
  const [watermarkPos, setWatermarkPos] = useState<ImageWatermarkPosition>('bottom-right');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [summary, setSummary] = useState<string | null>(null);

  const pickImages = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const imgs = (picked || []).filter(p => /\.(png|jpe?g|webp|bmp)$/i.test(p));
    if (imgs.length > 0) setFiles(prev => Array.from(new Set([...prev, ...imgs])));
  };

  const handleRun = async () => {
    if (files.length === 0 || !window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (!dir) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    setSummary(null);
    try {
      const res = await window.electronAPI.imageBatchProcess({
        inputPaths: files,
        outputDir: dir,
        targetFormat,
        quality,
        maxWidth: Number(maxWidth) > 0 ? Number(maxWidth) : undefined,
        maxHeight: Number(maxHeight) > 0 ? Number(maxHeight) : undefined,
        stripExif: true,
        watermark: watermarkText.trim() ? { text: watermarkText.trim(), position: watermarkPos } : undefined
      });
      setOutputs(res.succeeded.map(s => s.outputPath));
      setSummary(t('imageBatchDone', {
        count: res.succeeded.length,
        before: formatBytes(res.totalBeforeBytes),
        after: formatBytes(res.totalAfterBytes),
        saved: res.savedPercent
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('imageBatchIntro')}</p>
        <div className="doc-tools-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickImages()}>
            {t('imageBatchSelectFiles')}
          </button>
          {files.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFiles([])}>
              {t('toolClear')}
            </button>
          )}
        </div>
      </div>

      {files.length > 0 && (
        <ToolFileList t={t} files={files} onRemove={i => setFiles(prev => prev.filter((_, idx) => idx !== i))} />
      )}

      <div className="doc-tools-row" style={{ marginTop: 10 }}>
        <label>
          {t('mailMergeTarget')}
          <select className="select" value={targetFormat} onChange={e => setTargetFormat(e.target.value as ImageBatchTargetFormat)}>
            <option value="keep">{t('imageBatchKeepFormat')}</option>
            <option value="jpg">JPG</option>
            <option value="webp">WebP</option>
            <option value="png">PNG</option>
          </select>
        </label>
        <label>
          {t('imageBatchQuality')} ({quality}%)
          <input type="range" min={10} max={100} value={quality} onChange={e => setQuality(Number(e.target.value))} />
        </label>
        <label>
          {t('imageBatchMaxWidth')}
          <input className="input" type="number" min={0} placeholder="px" value={maxWidth} onChange={e => setMaxWidth(e.target.value)} />
        </label>
        <label>
          {t('imageBatchMaxHeight')}
          <input className="input" type="number" min={0} placeholder="px" value={maxHeight} onChange={e => setMaxHeight(e.target.value)} />
        </label>
      </div>

      <div className="doc-tools-row" style={{ marginTop: 10 }}>
        <label style={{ flex: 1 }}>
          {t('pdfWatermarkText')}
          <input className="input" value={watermarkText} placeholder={t('pdfPipelineOptional')} onChange={e => setWatermarkText(e.target.value)} />
        </label>
        <label>
          {t('imageBatchWatermarkPos')}
          <select className="select" value={watermarkPos} onChange={e => setWatermarkPos(e.target.value as ImageWatermarkPosition)}>
            <option value="bottom-right">{t('imageBatchPosBottomRight')}</option>
            <option value="center">{t('imageBatchPosCenter')}</option>
            <option value="tile">{t('imageBatchPosTile')}</option>
          </select>
        </label>
      </div>

      <div className="doc-tools-row" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-primary" disabled={busy || files.length === 0} onClick={() => void handleRun()}>
          {t('imageBatchRun')}
        </button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('imageBatchExifHint')}</span>
      </div>

      {summary && <div style={{ marginTop: 10, fontSize: 13, color: 'var(--color-primary)' }}>{summary}</div>}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default ImageBatchView;
