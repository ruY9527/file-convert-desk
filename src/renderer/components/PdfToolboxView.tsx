import React, { useState } from 'react';
import { PdfMetadata, PdfSplitMode, PdfToImageOptions, PdfWatermarkOptions } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import PdfOrganizer from './PdfOrganizer';

type SubTab = 'merge' | 'split' | 'watermark' | 'metadata' | 'outline' | 'images' | 'organize' | 'security' | 'pipeline';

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
  const [outputs, setOutputs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tabs: { value: SubTab; key: 'pdfMergeTab' | 'pdfSplitTab' | 'pdfWatermarkTab' | 'pdfMetadataTab' | 'pdfOutlineTab' | 'pdfToImagesTab' | 'pdfOrganizerTab' | 'pdfSecurityTab' | 'pdfPipelineTab' }[] = [
    { value: 'merge', key: 'pdfMergeTab' },
    { value: 'split', key: 'pdfSplitTab' },
    { value: 'watermark', key: 'pdfWatermarkTab' },
    { value: 'metadata', key: 'pdfMetadataTab' },
    { value: 'outline', key: 'pdfOutlineTab' },
    { value: 'images', key: 'pdfToImagesTab' },
    { value: 'organize', key: 'pdfOrganizerTab' },
    { value: 'security', key: 'pdfSecurityTab' },
    { value: 'pipeline', key: 'pdfPipelineTab' }
  ];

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

  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>{t('tabPdfToolbox')}</h3>
      <div className="settings-group" style={{ marginBottom: '16px' }}>
        {tabs.map(tab => (
          <button
            key={tab.value}
            type="button"
            style={{
              padding: '8px 14px', borderRadius: '6px', fontSize: '13px', cursor: 'pointer',
              border: '1px solid ' + (subTab === tab.value ? 'var(--primary-color)' : 'var(--border-color)'),
              background: subTab === tab.value ? 'var(--primary-color)' : 'var(--bg-surface)',
              color: subTab === tab.value ? 'var(--text-inverse)' : 'var(--text-primary)'
            }}
            onClick={() => {
              setSubTab(tab.value);
              setError(null);
              setOutputs([]);
              setEncryptPassword('');
              setDecryptPassword('');
              setPipelinePassword('');
            }}
          >{t(tab.key)}</button>
        ))}
      </div>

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
            type="text" value={rangeInput} onChange={e => setRangeInput(e.target.value)}
            placeholder={t('pdfRangeLabel')}
            style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-color)', marginBottom: '10px' }}
          />
          <div className="settings-group" style={{ marginBottom: '10px' }}>
            {(['extract-single', 'split-multiple'] as PdfSplitMode[]).map(mode => (
              <button key={mode} type="button"
                style={{
                  padding: '6px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer',
                  border: '1px solid ' + (splitMode === mode ? 'var(--primary-color)' : 'var(--border-color)'),
                  background: splitMode === mode ? 'var(--primary-color)' : 'var(--bg-surface)',
                  color: splitMode === mode ? 'var(--text-inverse)' : 'var(--text-primary)'
                }}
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
              <input type="text" value={watermark.text} onChange={e => setWatermark(prev => ({ ...prev, text: e.target.value }))}
                style={{ width: '100%', marginTop: '4px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
            </label>
            <label style={{ fontSize: '12px' }}>
              {t('pdfWatermarkFontSize')}
              <input type="number" min={8} max={120} value={watermark.fontSize}
                onChange={e => setWatermark(prev => ({ ...prev, fontSize: Number(e.target.value) }))}
                style={{ width: '80px', marginLeft: '6px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
            </label>
            <label style={{ fontSize: '12px' }}>
              {t('pdfWatermarkOpacity')}
              <input type="number" min={0.05} max={1} step={0.05} value={watermark.opacity}
                onChange={e => setWatermark(prev => ({ ...prev, opacity: Number(e.target.value) }))}
                style={{ width: '80px', marginLeft: '6px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
            </label>
            <label style={{ fontSize: '12px' }}>
              {t('pdfWatermarkColor')}
              <input type="color" value={watermark.color}
                onChange={e => setWatermark(prev => ({ ...prev, color: e.target.value }))}
                style={{ marginLeft: '6px', verticalAlign: 'middle' }} />
            </label>
            <label style={{ fontSize: '12px' }}>
              {t('pdfWatermarkRotate')}
              <input type="number" min={-90} max={90} value={watermark.rotate}
                onChange={e => setWatermark(prev => ({ ...prev, rotate: Number(e.target.value) }))}
                style={{ width: '70px', marginLeft: '6px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
            </label>
          </div>
          <div className="settings-group" style={{ marginBottom: '10px' }}>
            {(['center', 'tile'] as const).map(layout => (
              <button key={layout} type="button"
                style={{
                  padding: '6px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer',
                  border: '1px solid ' + (watermark.layout === layout ? 'var(--primary-color)' : 'var(--border-color)'),
                  background: watermark.layout === layout ? 'var(--primary-color)' : 'var(--bg-surface)',
                  color: watermark.layout === layout ? 'var(--text-inverse)' : 'var(--text-primary)'
                }}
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
                <input type="text" value={String(metadata[field] || '')}
                  onChange={e => setMetadata(prev => ({ ...prev, [field]: e.target.value }))}
                  style={{ width: '100%', marginTop: '4px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
              </label>
            ))}
            <label style={{ fontSize: '12px' }}>
              {t('pdfMetadataKeywordsField')}
              <input type="text" value={(metadata.keywords || []).join(', ')}
                onChange={e => setMetadata(prev => ({
                  ...prev,
                  keywords: e.target.value.split(',').map(k => k.trim()).filter(Boolean)
                }))}
                style={{ width: '100%', marginTop: '4px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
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
              <select value={imageFormat} onChange={e => setImageFormat(e.target.value as 'png' | 'jpg')}
                style={{ marginLeft: '6px', padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <option value="png">PNG</option>
                <option value="jpg">JPG</option>
              </select>
            </label>
            <label>
              {t('pdfToImagesScale')}
              <select value={imageScale} onChange={e => setImageScale(Number(e.target.value) as 1.5 | 2 | 3)}
                style={{ marginLeft: '6px', padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <option value={1.5}>1.5x</option>
                <option value={2}>2x</option>
                <option value={3}>3x</option>
              </select>
            </label>
            {imageFormat === 'jpg' && (
              <label>
                {t('pdfToImagesQuality')}
                <input type="number" min={60} max={100} value={imageQuality}
                  onChange={e => setImageQuality(Number(e.target.value))}
                  style={{ width: '70px', marginLeft: '6px', padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
              </label>
            )}
          </div>
          <div className="settings-group" style={{ marginBottom: '10px' }}>
            {(['files', 'zip', 'long-image'] as const).map(mode => (
              <button key={mode} type="button"
                style={{
                  padding: '6px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer',
                  border: '1px solid ' + (imageMode === mode ? 'var(--primary-color)' : 'var(--border-color)'),
                  background: imageMode === mode ? 'var(--primary-color)' : 'var(--bg-surface)',
                  color: imageMode === mode ? 'var(--text-inverse)' : 'var(--text-primary)'
                }}
                onClick={() => setImageMode(mode)}>
                {t(mode === 'files' ? 'pdfToImagesModeFiles' : mode === 'zip' ? 'pdfToImagesModeZip' : 'pdfToImagesModeLong')}
              </button>
            ))}
          </div>
          <input
            type="text" value={rangeInput} onChange={e => setRangeInput(e.target.value)}
            placeholder={t('pdfRangeLabel')}
            style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-color)', marginBottom: '10px' }}
          />
          <button type="button" className="btn btn-primary" disabled={busy || !imagesFile} onClick={handleToImages}>
            {t('pdfToImagesRun')}
          </button>
        </div>
      )}

      {subTab === 'organize' && <PdfOrganizer />}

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
              <input type="password" value={encryptPassword} onChange={e => setEncryptPassword(e.target.value)}
                placeholder={t('pdfEncryptPassword')}
                style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', marginBottom: '8px' }} />
              <button type="button" className="btn btn-primary" disabled={busy || !securityFile || !encryptPassword.trim()} onClick={handleEncrypt}>
                {t('pdfEncryptRun')}
              </button>
            </div>
            <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px' }}>
              <div className="settings-title">{t('pdfDecryptTitle')}</div>
              <input type="password" value={decryptPassword} onChange={e => setDecryptPassword(e.target.value)}
                placeholder={t('pdfDecryptPassword')}
                style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', marginBottom: '8px' }} />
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
            <input type="text" value={watermark.text} onChange={e => setWatermark(prev => ({ ...prev, text: e.target.value }))}
              placeholder={t('pdfPipelineOptional')}
              style={{ width: '100%', marginTop: '4px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
          </label>
          <label style={{ display: 'block', fontSize: '12px', marginBottom: '10px' }}>
            {t('pdfEncryptPassword')}
            <input type="password" value={pipelinePassword} onChange={e => setPipelinePassword(e.target.value)}
              placeholder={t('pdfPipelineOptional')}
              style={{ width: '100%', marginTop: '4px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
          </label>
          <button type="button" className="btn btn-primary" disabled={busy || mergeFiles.length < 2} onClick={handlePipeline}>
            {t('pdfPipelineRun')}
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
  );
};

function splitBaseName(filePath: string): string {
  const name = filePath.split(/[\\/]/).pop() || 'document';
  return name.replace(/\.pdf$/i, '');
}

export default PdfToolboxView;
