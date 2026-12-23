import React, { useState } from 'react';
import { CompressionPreset, PdfMetadata, PdfSplitMode, PdfToImageOptions, PdfWatermarkOptions } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import PdfOrganizer from './PdfOrganizer';
import PdfAnnotateView from './PdfAnnotateView';

type SubTab = 'merge' | 'split' | 'watermark' | 'metadata' | 'outline' | 'images' | 'organize' | 'security' | 'pipeline' | 'images-to-pdf' | 'compress' | 'page-numbers' | 'nup' | 'annotate';

type TabKey = 'pdfMergeTab' | 'pdfSplitTab' | 'pdfWatermarkTab' | 'pdfMetadataTab' | 'pdfOutlineTab' | 'pdfToImagesTab' | 'pdfOrganizerTab' | 'pdfSecurityTab' | 'pdfPipelineTab' | 'pdfImagesToPdfTab' | 'pdfCompressTab' | 'pdfPageNumbersTitle' | 'pdfNUpTitle' | 'pdfAnnotateTitle';

const MENU_GROUPS: { titleKey: 'toolboxGroupPage' | 'toolboxGroupTransform' | 'toolboxGroupSecurity'; items: { value: SubTab; key: TabKey }[] }[] = [
  {
    titleKey: 'toolboxGroupPage',
    items: [
      { value: 'merge', key: 'pdfMergeTab' },
      { value: 'split', key: 'pdfSplitTab' },
      { value: 'outline', key: 'pdfOutlineTab' },
      { value: 'organize', key: 'pdfOrganizerTab' },
      { value: 'images-to-pdf', key: 'pdfImagesToPdfTab' },
      { value: 'nup', key: 'pdfNUpTitle' }
    ]
  },
  {
    titleKey: 'toolboxGroupTransform',
    items: [
      { value: 'images', key: 'pdfToImagesTab' },
      { value: 'compress', key: 'pdfCompressTab' }
    ]
  },
  {
    titleKey: 'toolboxGroupSecurity',
    items: [
      { value: 'annotate', key: 'pdfAnnotateTitle' },
      { value: 'watermark', key: 'pdfWatermarkTab' },
      { value: 'page-numbers', key: 'pdfPageNumbersTitle' },
      { value: 'security', key: 'pdfSecurityTab' },
      { value: 'metadata', key: 'pdfMetadataTab' },
      { value: 'pipeline', key: 'pdfPipelineTab' }
    ]
  }
];

const DEFAULT_WATERMARK: PdfWatermarkOptions = {
  text: '',
  fontSize: 36,
  opacity: 0.25,
  color: '#808080',
  rotate: 30,
  layout: 'center'
};

/** PDF 工具箱：合并、拆分/提取、水印（v2.1 阶段 3 扩展元数据与书签拆分） */
const PdfToolboxView: React.FC = () => {
  const { t } = useTranslation();
  const [subTab, setSubTab] = useState<SubTab>('merge');
  const [mergeFiles, setMergeFiles] = useState<string[]>([]);
  const [splitFile, setSplitFile] = useState('');
  const [rangeInput, setRangeInput] = useState('');
  const [splitMode, setSplitMode] = useState<PdfSplitMode>('extract-single');
  const [watermarkFile, setWatermarkFile] = useState('');
  const [watermark, setWatermark] = useState<PdfWatermarkOptions>(DEFAULT_WATERMARK);
  const [metadataFile, setMetadataFile] = useState('');
  const [metadata, setMetadata] = useState<PdfMetadata>({});
  const [outlineFile, setOutlineFile] = useState('');
  const [imagesFile, setImagesFile] = useState('');
  const [imageFormat, setImageFormat] = useState<'png' | 'jpg'>('png');
  const [imageScale, setImageScale] = useState<1.5 | 2 | 3>(2);
  const [imageQuality, setImageQuality] = useState(90);
  const [imageMode, setImageMode] = useState<'files' | 'zip' | 'long-image'>('files');
  const [securityFile, setSecurityFile] = useState('');
  const [encryptPassword, setEncryptPassword] = useState('');
  const [decryptPassword, setDecryptPassword] = useState('');
  const [pipelinePassword, setPipelinePassword] = useState('');
  const [imagePdfFiles, setImagePdfFiles] = useState<string[]>([]);
  const [imagePdfPageMode, setImagePdfPageMode] = useState<'fit-image' | 'A4' | 'Letter'>('fit-image');
  const [imagePdfMargin, setImagePdfMargin] = useState<'none' | 'narrow' | 'normal'>('normal');
  const [imagePdfAutoRotate, setImagePdfAutoRotate] = useState(true);
  const [imagePdfQuality, setImagePdfQuality] = useState(85);
  const [compressFile, setCompressFile] = useState('');
  const [compressPreset, setCompressPreset] = useState<CompressionPreset>('balanced');
  const [compressNotice, setCompressNotice] = useState<string | null>(null);
  const [pageNumFile, setPageNumFile] = useState('');
  const [pageNumPosition, setPageNumPosition] = useState<'bottom-center' | 'bottom-right' | 'top-right'>('bottom-center');
  const [pageNumFormat, setPageNumFormat] = useState<'1' | '1 / N' | 'Page 1'>('1');
  const [pageNumSkipFirst, setPageNumSkipFirst] = useState(false);
  const [nUpFile, setNUpFile] = useState('');
  const [nUpPerSheet, setNUpPerSheet] = useState<2 | 4>(4);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickPdfs = async (multiple: boolean): Promise<string[]> => {
    if (!window.electronAPI) return [];
    const paths = await window.electronAPI.selectFiles();
    const pdfs = paths.filter(p => p.toLowerCase().endsWith('.pdf'));
    if (pdfs.length === 0 && paths.length > 0) setError('请选择 PDF 文件');
    return multiple ? pdfs : pdfs.slice(0, 1);
  };

  const pickOutputFile = async (defaultName: string): Promise<string | undefined> => {
    if (!window.electronAPI) return undefined;
    const dir = await window.electronAPI.selectOutputDir();
    return dir ? `${dir.replace(/[\\/]$/, '')}/${defaultName}` : undefined;
  };

  const run = async (task: () => Promise<string[]>) => {
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      setOutputs(await task());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const move = (index: number, delta: number) => {
    setMergeFiles(prev => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleMerge = () => run(async () => {
    const out = await pickOutputFile('merged.pdf');
    if (!out) return [];
    return [await window.electronAPI!.pdfMerge(mergeFiles, out)];
  });

  const handleSplit = () => run(async () => {
    const dir = await window.electronAPI!.selectOutputDir();
    if (!dir) return [];
    return window.electronAPI!.pdfSplit(splitFile, rangeInput, dir, splitMode);
  });

  const handleWatermark = () => run(async () => {
    const base = splitBaseName(watermarkFile);
    const out = await pickOutputFile(`${base}-watermarked.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfWatermark(watermarkFile, out, watermark)];
  });

  const loadMetadata = async () => {
    setError(null);
    try {
      setMetadata(await window.electronAPI!.pdfGetMetadata(metadataFile));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveMetadata = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(metadataFile)}-meta.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfUpdateMetadata(metadataFile, out, metadata)];
  });

  const handleStripMetadata = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(metadataFile)}-clean.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfStripMetadata(metadataFile, out)];
  });

  const handleOutlineSplit = () => run(async () => {
    const dir = await window.electronAPI!.selectOutputDir();
    if (!dir) return [];
    return window.electronAPI!.pdfSplitOutline(outlineFile, dir);
  });

  const handleToImages = () => run(async () => {
    const dir = await window.electronAPI!.selectOutputDir();
    if (!dir) return [];
    const options: PdfToImageOptions = {
      inputPath: imagesFile,
      outputDir: dir,
      format: imageFormat,
      scale: imageScale,
      quality: imageQuality,
      mode: imageMode,
      pageRanges: rangeInput
    };
    const result = await window.electronAPI!.pdfToImages(options);
    return result.outputs;
  });

  const handleEncrypt = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(securityFile)}-encrypted.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfEncrypt(securityFile, out, encryptPassword)];
  });

  const handleDecrypt = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(securityFile)}-decrypted.pdf`);
    if (!out) return [];
    const res = await window.electronAPI!.pdfDecrypt(securityFile, out, decryptPassword);
    if (!res.success) {
      throw new Error(res.code === 'PASSWORD_INCORRECT' ? t('pdfPasswordWrong') : (res.error || t('errPassword')));
    }
    return res.outputPath ? [res.outputPath] : [];
  });

  const handlePipeline = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(mergeFiles[0] || 'document')}-pipeline.pdf`);
    if (!out) return [];
    const res = await window.electronAPI!.pdfPipeline({
      inputPaths: mergeFiles,
      outputPath: out,
      watermark: watermark.text.trim() ? watermark : undefined,
      encryptPassword: pipelinePassword.trim() || undefined
    });
    return [res.outputPath];
  });

  const handleImagesToPdf = () => run(async () => {
    const out = await pickOutputFile('images-combined.pdf');
    if (!out) return [];
    return [await window.electronAPI!.imagesToPdf({
      inputPaths: imagePdfFiles,
      outputPath: out,
      pageMode: imagePdfPageMode,
      margin: imagePdfMargin,
      autoRotate: imagePdfAutoRotate,
      jpegQuality: imagePdfQuality
    })];
  });

  const handleCompress = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(compressFile)}-compressed.pdf`);
    if (!out) return [];
    const res = await window.electronAPI!.pdfCompress(compressFile, out, compressPreset);
    setCompressNotice(res.keptOriginal
      ? t('pdfCompressKeptOriginal')
      : t('pdfCompressResult', { a: formatBytes(res.originalSize), b: formatBytes(res.compressedSize), p: res.savedPercent }));
    return [res.outputPath];
  });

  const handleAddPageNumbers = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(pageNumFile)}-numbered.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfAddPageNumbers(pageNumFile, out, {
      position: pageNumPosition,
      format: pageNumFormat,
      skipFirstPage: pageNumSkipFirst
    })];
  });

  const handleNUp = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(nUpFile)}-${nUpPerSheet}up.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfNUp(nUpFile, out, nUpPerSheet)];
  });

  return (
    <div className="toolbox-layout">
      <div className="toolbox-menu" role="tablist" aria-label={t('tabPdfToolbox')}>
        {MENU_GROUPS.map(group => (
          <div key={group.titleKey}>
            <div className="toolbox-group-title">{t(group.titleKey)}</div>
            {group.items.map(item => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={subTab === item.value}
                className={`toolbox-menu-item ${subTab === item.value ? 'active' : ''}`}
                onClick={() => {
                  setSubTab(item.value);
                  setError(null);
                  setOutputs([]);
                  setEncryptPassword('');
                  setDecryptPassword('');
                  setPipelinePassword('');
                  setCompressNotice(null);
                }}
              >{t(item.key)}</button>
            ))}
          </div>
        ))}
      </div>

      <div className="toolbox-panel" role="tabpanel">
      {subTab === 'merge' && (
        <div>
          <button type="button" className="btn btn-secondary" onClick={async () => {
            const picked = await pickPdfs(true);
            if (picked.length > 0) setMergeFiles(prev => [...prev, ...picked]);
          }}>
            {t('pdfSelectFiles')}
          </button>
          {mergeFiles.length > 0 && (
            <ul style={{ margin: '12px 0', paddingLeft: '18px', fontSize: '13px' }}>
              {mergeFiles.map((file, index) => (
                <li key={`${file}:${index}`} style={{ marginBottom: '6px', wordBreak: 'break-all' }}>
                  {file}
                  <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '8px' }}
                    disabled={index === 0} onClick={() => move(index, -1)}>{t('pdfMoveUp')}</button>
                  <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '4px' }}
                    disabled={index === mergeFiles.length - 1} onClick={() => move(index, 1)}>{t('pdfMoveDown')}</button>
                  <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '4px' }}
                    onClick={() => setMergeFiles(prev => prev.filter((_, i) => i !== index))}>{t('remove')}</button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn btn-primary" disabled={busy || mergeFiles.length < 2} onClick={handleMerge}>
            {t('pdfMergeRun')}
          </button>
        </div>
      )}

      {subTab === 'split' && (
        <div>
          <div style={{ marginBottom: '10px' }}>
            <button type="button" className="btn btn-secondary" onClick={async () =>
              setSplitFile((await pickPdfs(false))[0] || '')}>{t('pdfSelectSingle')}</button>
            {splitFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px', wordBreak: 'break-all' }}>{splitFile}</div>}
          </div>
          <input
            className="input"
            type="text" value={rangeInput} onChange={e => setRangeInput(e.target.value)}
            placeholder={t('pdfRangeLabel')}
            style={{ marginBottom: '10px' }}
          />
          <div className="settings-group" style={{ marginBottom: '10px' }}>
            {(['extract-single', 'split-multiple'] as PdfSplitMode[]).map(mode => (
              <button key={mode} type="button"
                className={`segment-btn ${splitMode === mode ? 'active' : ''}`}
                onClick={() => setSplitMode(mode)}>
                {t(mode === 'extract-single' ? 'pdfSplitModeExtract' : 'pdfSplitModeMultiple')}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-primary" disabled={busy || !splitFile} onClick={handleSplit}>
            {t('pdfSplitRun')}
          </button>
        </div>
      )}

      {subTab === 'watermark' && (
        <div>
          <div style={{ marginBottom: '10px' }}>
            <button type="button" className="btn btn-secondary" onClick={async () =>
              setWatermarkFile((await pickPdfs(false))[0] || '')}>{t('pdfSelectSingle')}</button>
            {watermarkFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px', wordBreak: 'break-all' }}>{watermarkFile}</div>}
          </div>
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
          <button type="button" className="btn btn-primary" disabled={busy || !watermarkFile || !watermark.text.trim()} onClick={handleWatermark}>
            {t('pdfWatermarkRun')}
          </button>
        </div>
      )}

      {subTab === 'metadata' && (
        <div>
          <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={async () =>
              setMetadataFile((await pickPdfs(false))[0] || '')}>{t('pdfSelectSingle')}</button>
            {metadataFile && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={loadMetadata}>
                {t('pdfMetadataLoad')}
              </button>
            )}
            {metadataFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all' }}>{metadataFile}</div>}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', marginBottom: '12px' }}>
            {([
              ['title', 'pdfMetadataTitleField'],
              ['author', 'pdfMetadataAuthorField'],
              ['subject', 'pdfMetadataSubjectField'],
              ['creator', 'pdfMetadataCreatorField'],
              ['producer', 'pdfMetadataProducerField']
            ] as const).map(([field, labelKey]) => (
              <label key={field} style={{ fontSize: '12px' }}>
                {t(labelKey)}
                <input className="input" type="text" value={String(metadata[field] || '')}
                  onChange={e => setMetadata(prev => ({ ...prev, [field]: e.target.value }))}
                  style={{ marginTop: '4px' }} />
              </label>
            ))}
            <label style={{ fontSize: '12px' }}>
              {t('pdfMetadataKeywordsField')}
              <input className="input" type="text" value={(metadata.keywords || []).join(', ')}
                onChange={e => setMetadata(prev => ({
                  ...prev,
                  keywords: e.target.value.split(',').map(k => k.trim()).filter(Boolean)
                }))}
                style={{ marginTop: '4px' }} />
            </label>
          </div>
          <div className="settings-group">
            <button type="button" className="btn btn-primary" disabled={busy || !metadataFile} onClick={handleSaveMetadata}>
              {t('pdfMetadataSave')}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy || !metadataFile} onClick={handleStripMetadata}>
              {t('pdfMetadataStrip')}
            </button>
          </div>
        </div>
      )}

      {subTab === 'outline' && (
        <div>
          <div style={{ marginBottom: '10px' }}>
            <button type="button" className="btn btn-secondary" onClick={async () =>
              setOutlineFile((await pickPdfs(false))[0] || '')}>{t('pdfSelectSingle')}</button>
            {outlineFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px', wordBreak: 'break-all' }}>{outlineFile}</div>}
          </div>
          <button type="button" className="btn btn-primary" disabled={busy || !outlineFile} onClick={handleOutlineSplit}>
            {t('pdfOutlineRun')}
          </button>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '10px' }}>{t('pdfOutlineEmpty')}</div>
        </div>
      )}

      {subTab === 'images' && (
        <div>
          <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={async () =>
              setImagesFile((await pickPdfs(false))[0] || '')}>{t('pdfSelectSingle')}</button>
            {imagesFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all' }}>{imagesFile}</div>}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', marginBottom: '10px', fontSize: '12px' }}>
            <label>
              {t('pdfToImagesFormat')}
              <select className="select select-sm" style={{ width: 'auto', marginLeft: '6px' }} value={imageFormat} onChange={e => setImageFormat(e.target.value as 'png' | 'jpg')}>
                <option value="png">PNG</option>
                <option value="jpg">JPG</option>
              </select>
            </label>
            <label>
              {t('pdfToImagesScale')}
              <select className="select select-sm" style={{ width: 'auto', marginLeft: '6px' }} value={imageScale} onChange={e => setImageScale(Number(e.target.value) as 1.5 | 2 | 3)}>
                <option value={1.5}>1.5x</option>
                <option value={2}>2x</option>
                <option value={3}>3x</option>
              </select>
            </label>
            {imageFormat === 'jpg' && (
              <label>
                {t('pdfToImagesQuality')}
                <input className="input input-sm" type="number" min={60} max={100} value={imageQuality}
                  onChange={e => setImageQuality(Number(e.target.value))}
                  style={{ width: '70px', marginLeft: '6px' }} />
              </label>
            )}
          </div>
          <div className="settings-group" style={{ marginBottom: '10px' }}>
            {(['files', 'zip', 'long-image'] as const).map(mode => (
              <button key={mode} type="button"
                className={`segment-btn ${imageMode === mode ? 'active' : ''}`}
                onClick={() => setImageMode(mode)}>
                {t(mode === 'files' ? 'pdfToImagesModeFiles' : mode === 'zip' ? 'pdfToImagesModeZip' : 'pdfToImagesModeLong')}
              </button>
            ))}
          </div>
          <input
            className="input"
            type="text" value={rangeInput} onChange={e => setRangeInput(e.target.value)}
            placeholder={t('pdfRangeLabel')}
            style={{ marginBottom: '10px' }}
          />
          <button type="button" className="btn btn-primary" disabled={busy || !imagesFile} onClick={handleToImages}>
            {t('pdfToImagesRun')}
          </button>
        </div>
      )}

      {subTab === 'organize' && <PdfOrganizer />}

      {subTab === 'annotate' && <PdfAnnotateView />}

      {subTab === 'security' && (
        <div>
          <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={async () =>
              setSecurityFile((await pickPdfs(false))[0] || '')}>{t('pdfSelectSingle')}</button>
            {securityFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all' }}>{securityFile}</div>}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
            <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px' }}>
              <div className="settings-title">{t('pdfEncryptTitle')}</div>
              <input className="input" type="password" value={encryptPassword} onChange={e => setEncryptPassword(e.target.value)}
                placeholder={t('pdfEncryptPassword')}
                style={{ marginBottom: '8px' }} />
              <button type="button" className="btn btn-primary" disabled={busy || !securityFile || !encryptPassword.trim()} onClick={handleEncrypt}>
                {t('pdfEncryptRun')}
              </button>
            </div>
            <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px' }}>
              <div className="settings-title">{t('pdfDecryptTitle')}</div>
              <input className="input" type="password" value={decryptPassword} onChange={e => setDecryptPassword(e.target.value)}
                placeholder={t('pdfDecryptPassword')}
                style={{ marginBottom: '8px' }} />
              <button type="button" className="btn btn-primary" disabled={busy || !securityFile || !decryptPassword.trim()} onClick={handleDecrypt}>
                {t('pdfDecryptRun')}
              </button>
            </div>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '10px' }}>{t('pdfPasswordPrivacyHint')}</div>
        </div>
      )}

      {subTab === 'pipeline' && (
        <div>
          <div style={{ fontSize: '13px', marginBottom: '10px', color: 'var(--text-secondary)' }}>{t('pdfPipelineHint')}</div>
          <div className="settings-group" style={{ marginBottom: '10px' }}>
            <button type="button" className="btn btn-secondary" onClick={async () => {
              const picked = await pickPdfs(true);
              if (picked.length > 0) setMergeFiles(prev => [...prev, ...picked]);
            }}>{t('pdfSelectFiles')}</button>
            {mergeFiles.length > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMergeFiles([])}>{t('remove')}</button>
            )}
          </div>
          {mergeFiles.length > 0 && (
            <ul style={{ margin: '8px 0', paddingLeft: '18px', fontSize: '12px', wordBreak: 'break-all' }}>
              {mergeFiles.map((file, i) => <li key={`${file}:${i}`}>{file}</li>)}
            </ul>
          )}
          <label style={{ display: 'block', fontSize: '12px', marginBottom: '8px' }}>
            {t('pdfWatermarkText')}
            <input className="input" type="text" value={watermark.text} onChange={e => setWatermark(prev => ({ ...prev, text: e.target.value }))}
              placeholder={t('pdfPipelineOptional')}
              style={{ marginTop: '4px' }} />
          </label>
          <label style={{ display: 'block', fontSize: '12px', marginBottom: '10px' }}>
            {t('pdfEncryptPassword')}
            <input className="input" type="password" value={pipelinePassword} onChange={e => setPipelinePassword(e.target.value)}
              placeholder={t('pdfPipelineOptional')}
              style={{ marginTop: '4px' }} />
          </label>
          <button type="button" className="btn btn-primary" disabled={busy || mergeFiles.length < 2} onClick={handlePipeline}>
            {t('pdfPipelineRun')}
          </button>
        </div>
      )}

      {subTab === 'images-to-pdf' && (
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
                    disabled={index === 0} onClick={() => setImagePdfFiles(prev => {
                      const next = [...prev]; [next[index], next[index - 1]] = [next[index - 1], next[index]]; return next;
                    })}>{t('pdfMoveUp')}</button>
                  <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '4px' }}
                    disabled={index === imagePdfFiles.length - 1} onClick={() => setImagePdfFiles(prev => {
                      const next = [...prev]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; return next;
                    })}>{t('pdfMoveDown')}</button>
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
          <button type="button" className="btn btn-primary" disabled={busy || imagePdfFiles.length === 0} onClick={handleImagesToPdf}>
            {t('pdfImagesToPdfRun')}
          </button>
        </div>
      )}

      {subTab === 'compress' && (
        <div>
          <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={async () =>
              setCompressFile((await pickPdfs(false))[0] || '')}>{t('pdfCompressSelect')}</button>
            {compressFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all' }}>{compressFile}</div>}
          </div>
          <div className="settings-group" style={{ marginBottom: '10px' }}>
            {(['light', 'balanced', 'extreme'] as CompressionPreset[]).map(preset => (
              <button key={preset} type="button"
                className={`segment-btn ${compressPreset === preset ? 'active' : ''}`}
                onClick={() => setCompressPreset(preset)}>
                {t(preset === 'light' ? 'pdfCompressLight' : preset === 'balanced' ? 'pdfCompressBalanced' : 'pdfCompressExtreme')}
              </button>
            ))}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>{t('pdfCompressHint')}</div>
          <button type="button" className="btn btn-primary" disabled={busy || !compressFile} onClick={handleCompress}>
            {t('pdfCompressRun')}
          </button>
          {compressNotice && <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '10px' }}>{compressNotice}</div>}
        </div>
      )}

      {subTab === 'page-numbers' && (
        <div>
          <div className="settings-title">{t('pdfPageNumbersTitle')}</div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={async () =>
            setPageNumFile((await pickPdfs(false))[0] || '')}>{t('pdfSelectSingle')}</button>
          {pageNumFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '6px 0', wordBreak: 'break-all' }}>{pageNumFile}</div>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', margin: '10px 0', fontSize: '12px' }}>
            <label>{t('pdfPageNumbersPosition')}
              <select className="select select-sm" style={{ width: 'auto', marginLeft: '6px' }} value={pageNumPosition} onChange={e => setPageNumPosition(e.target.value as typeof pageNumPosition)}>
                <option value="bottom-center">{t('pdfPagePosBottomCenter')}</option>
                <option value="bottom-right">{t('pdfPagePosBottomRight')}</option>
                <option value="top-right">{t('pdfPagePosTopRight')}</option>
              </select>
            </label>
            <label>{t('pdfPageNumbersFormat')}
              <select className="select select-sm" style={{ width: 'auto', marginLeft: '6px' }} value={pageNumFormat} onChange={e => setPageNumFormat(e.target.value as typeof pageNumFormat)}>
                <option value="1">1</option>
                <option value="1 / N">1 / N</option>
                <option value="Page 1">Page 1</option>
              </select>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input type="checkbox" checked={pageNumSkipFirst} onChange={e => setPageNumSkipFirst(e.target.checked)} />
              {t('pdfPageNumbersSkipFirst')}
            </label>
          </div>
          <button type="button" className="btn btn-primary" disabled={busy || !pageNumFile} onClick={handleAddPageNumbers}>
            {t('pdfPageNumbersRun')}
          </button>
        </div>
      )}

      {subTab === 'nup' && (
        <div>
          <div className="settings-title">{t('pdfNUpTitle')}</div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={async () =>
            setNUpFile((await pickPdfs(false))[0] || '')}>{t('pdfSelectSingle')}</button>
          {nUpFile && <div style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '6px 0', wordBreak: 'break-all' }}>{nUpFile}</div>}
          <div className="settings-group" style={{ margin: '10px 0' }}>
            {([2, 4] as const).map(n => (
              <button key={n} type="button"
                className={`segment-btn ${nUpPerSheet === n ? 'active' : ''}`}
                onClick={() => setNUpPerSheet(n)}>{n}-up</button>
            ))}
          </div>
          <button type="button" className="btn btn-primary" disabled={busy || !nUpFile} onClick={handleNUp}>
            {t('pdfNUpRun')}
          </button>
        </div>
      )}

      {error && <div style={{ marginTop: '12px', color: 'var(--color-error)', fontSize: '13px' }}>{error}</div>}
      {outputs.length > 0 && (
        <div style={{ marginTop: '14px', fontSize: '13px' }}>
          <div>{t('pdfToolboxDone', { count: outputs.length })}</div>
          {outputs.map((out, i) => (
            <div key={`${out}:${i}`} style={{ marginTop: '4px', wordBreak: 'break-all', color: 'var(--text-secondary)' }}>
              {t('pdfToolboxOutput')}：{out}
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '8px' }}
                onClick={() => window.electronAPI?.showItemInFolder(out)}>{t('openFolder')}</button>
            </div>
          ))}
        </div>
      )}
      </div>
    </div>
  );
};

function splitBaseName(filePath: string): string {
  const name = filePath.split(/[\\/]/).pop() || 'document';
  return name.replace(/\.pdf$/i, '');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default PdfToolboxView;
