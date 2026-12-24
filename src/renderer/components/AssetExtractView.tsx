import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import type { ExtractAssetsResult } from '../../converter/asset-extractor';
import { Alert, File, Folder, Upload } from './Icons';

interface AssetExtractViewProps {
  externalPaths?: string[];
}

const SUPPORTED_RE = /\.(docx|pptx|epub|pdf)$/i;

/** v3.4 阶段 4：文档内嵌图片一键提取（DOCX / PPTX / EPUB / PDF，支持文件夹或 .zip） */
const AssetExtractView: React.FC<AssetExtractViewProps> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [inputPath, setInputPath] = useState('');
  const [zipMode, setZipMode] = useState(false);
  const [outputDir, setOutputDir] = useState('');
  const [zipPath, setZipPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExtractAssetsResult | null>(null);

  const applyInput = (picked: string) => {
    setInputPath(picked);
    setResult(null);
    const dir = picked.replace(/[\\/][^\\/]+$/, '');
    const stem = (picked.split(/[\\/]/).pop() || 'document').replace(/\.[^.]+$/, '');
    if (dir && dir !== picked) {
      if (!outputDir) setOutputDir(`${dir}${picked.includes('\\') ? '\\' : '/'}${stem}_assets`);
      if (!zipPath) setZipPath(`${dir}${picked.includes('\\') ? '\\' : '/'}${stem}_assets.zip`);
    }
  };

  useEffect(() => {
    if (externalPaths && externalPaths.length > 0) {
      const picked = externalPaths.find(p => SUPPORTED_RE.test(p));
      if (picked) applyInput(picked);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPaths]);

  const selectInput = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    const picked = files.find(p => SUPPORTED_RE.test(p));
    if (picked) applyInput(picked);
  };

  const pickOutputDir = async () => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) setOutputDir(dir);
  };

  const pickZipPath = async () => {
    if (!window.electronAPI) return;
    const picked = await window.electronAPI.selectSavePath('embedded-assets.zip', ['zip']);
    if (picked) setZipPath(picked);
  };

  const run = async () => {
    if (!window.electronAPI || !inputPath) return;
    setBusy(true);
    try {
      const options = zipMode
        ? { inputPath, zipPath }
        : { inputPath, outputDir: outputDir || undefined };
      const res = await window.electronAPI.extractAssets(options);
      setResult(res);
      if (res.assets.length === 0) {
        toast(t('assetExtractEmpty'), 'info');
      } else {
        toast(t('assetExtractDone', {
          count: res.assets.length,
          duplicates: res.duplicates,
          output: res.outputPath
        }), 'success');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const canRun = Boolean(inputPath) && !busy && (!zipMode || Boolean(zipPath));

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('assetExtractHint')}</p>
        <div className="doc-tools-row doc-checks">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void selectInput()}>
            <Upload /> {t('docStatsSelect')}
          </button>
          <span className="doc-tools-path" title={inputPath}>{inputPath || t('docStatsEmpty')}</span>
        </div>
        <div className="doc-tools-row doc-checks">
          <label className="doc-tools-label">
            <input type="checkbox" checked={!zipMode} onChange={e => setZipMode(!e.target.checked)} />
            {' '}{t('assetExtractFolder')}
          </label>
          <label className="doc-tools-label">
            <input type="checkbox" checked={zipMode} onChange={e => setZipMode(e.target.checked)} />
            {' '}{t('assetExtractZip')}
          </label>
          {zipMode ? (
            <>
              <span className="doc-tools-path" title={zipPath}>{zipPath || t('docStatsEmpty')}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickZipPath()}>
                <File /> {t('pdfBatchSelectDir')}
              </button>
            </>
          ) : (
            <>
              <span className="doc-tools-path" title={outputDir}>{outputDir || t('docStatsEmpty')}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickOutputDir()}>
                <Folder /> {t('pdfBatchSelectDir')}
              </button>
            </>
          )}
          <button type="button" className="btn btn-primary btn-sm" disabled={!canRun} onClick={() => void run()}>
            <File /> {busy ? t('ocrRunning') : t('assetExtractRun')}
          </button>
        </div>
      </div>

      {result && (
        <div className="ocr-result">
          {result.assets.length === 0 ? (
            <div className="doc-stats-banner">{t('assetExtractEmpty')}</div>
          ) : (
            <div className="doc-stats-banner">
              {t('assetExtractDone', {
                count: result.assets.length,
                duplicates: result.duplicates,
                output: result.outputPath
              })}
            </div>
          )}
          {result.warnings.length > 0 && (
            <div className="ocr-proofread-banner">
              {result.warnings.map((warning, index) => (
                <span key={index}><Alert /> {warning}</span>
              ))}
            </div>
          )}
          {result.assets.length > 0 && (
            <div className="doc-tools-row">
              {result.assets.map(asset => (
                <span key={asset.name} className="ocr-lang-chip" title={`${asset.source} · ${asset.size} bytes`}>
                  {asset.name}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AssetExtractView;
