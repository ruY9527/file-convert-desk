import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import type { OcrResult } from '../../converter/ocr-service';
import { Alert, File, Pen, Refresh, Trash, Upload } from './Icons';

interface OcrViewProps {
  /** 打开预览校对态（复用 PreviewModal 编辑模式） */
  onOpenProofread: (filePath: string, fileName: string, lowConfidenceLines: number[]) => void;
  /** 由全局拖拽进入的图片路径 */
  externalPaths?: string[];
}

const OcrView: React.FC<OcrViewProps> = ({ onOpenProofread, externalPaths }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [imagePath, setImagePath] = useState('');
  const [languages, setLanguages] = useState<{ code: string; size: number }[]>([]);
  const [language, setLanguage] = useState('eng');
  const [threshold, setThreshold] = useState(70);
  const [result, setResult] = useState<OcrResult | null>(null);
  const [outputPath, setOutputPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const refreshLanguages = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      const list = await window.electronAPI.ocrLanguagesList();
      setLanguages(list);
      if (list.length > 0 && !list.some(l => l.code === language)) setLanguage(list[0].code);
    } catch { /* 忽略 */ }
  }, [language]);

  useEffect(() => { void refreshLanguages(); }, [refreshLanguages]);
  useEffect(() => {
    if (externalPaths && externalPaths.length > 0) setImagePath(externalPaths[0]);
  }, [externalPaths]);

  const handleSelectImage = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    if (files.length > 0) setImagePath(files[0]);
  };

  const handleImportLang = async () => {
    if (!window.electronAPI) return;
    try {
      const code = await window.electronAPI.ocrLanguageImport();
      if (code) {
        toast(t('settingsSaved'), 'success');
        await refreshLanguages();
        setLanguage(code);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const handleDeleteLang = async (code: string) => {
    if (!window.electronAPI) return;
    try {
      await window.electronAPI.ocrLanguageDelete(code);
      await refreshLanguages();
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const handleRun = async () => {
    if (!window.electronAPI || !imagePath) return;
    setBusy(true);
    setProgress(0);
    setResult(null);
    try {
      const { result: res, outputPath: out } = await window.electronAPI.ocrRun(imagePath, {
        language,
        threshold,
        onProgress: p => setProgress(p)
      });
      setResult(res);
      setOutputPath(out);
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('ocrIntro')}</p>
        <div className="doc-tools-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSelectImage()}>
            <Upload /> {t('ocrSelectImage')}
          </button>
          <span className="doc-tools-path" title={imagePath}>{imagePath || t('docStatsEmpty')}</span>
        </div>
        <div className="doc-tools-row doc-checks">
          <label className="doc-tools-label">{t('ocrLanguage')}</label>
          <select className="select select-sm" style={{ width: '160px' }} value={language} onChange={e => setLanguage(e.target.value)}>
            {languages.length === 0 && <option value="eng">eng</option>}
            {languages.map(lang => <option key={lang.code} value={lang.code}>{lang.code}</option>)}
          </select>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleImportLang()}>
            <Upload /> {t('ocrImportLang')}
          </button>
          <label className="doc-tools-label">{t('ocrThreshold')}</label>
          <input type="number" className="input input-sm" min={0} max={100} value={threshold}
            onChange={e => setThreshold(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} style={{ width: '72px' }} />
          <button type="button" className="btn btn-primary btn-sm" disabled={!imagePath || busy} onClick={() => void handleRun()}>
            <File /> {busy ? `${t('ocrRunning')} ${progress}%` : t('ocrStart')}
          </button>
        </div>
        {languages.length > 0 && (
          <div className="doc-tools-row">
            <span className="doc-tools-label">{t('ocrInstalledLangs')}：</span>
            {languages.map(lang => (
              <span key={lang.code} className="ocr-lang-chip">
                {lang.code}
                <button type="button" className="icon-btn" title={t('docMergeRemove')} onClick={() => void handleDeleteLang(lang.code)}><Trash /></button>
              </span>
            ))}
          </div>
        )}
      </div>

      {result && (
        <div className="ocr-result">
          <div className="doc-stats-banner">
            {t('ocrResultSummary', { total: result.lines.length, low: result.lowConfidenceLines.length })}
          </div>
          {result.lowConfidenceLines.length > 0 && (
            <div className="ocr-proofread-banner">
              <span><Alert /> {t('ocrLowConfNotice', { count: result.lowConfidenceLines.length })}</span>
              <div className="doc-tools-row">
                <button type="button" className="btn btn-primary btn-sm" onClick={() =>
                  onOpenProofread(outputPath, outputPath.split(/[\\/]/).pop() || 'ocr.txt', result.lowConfidenceLineNumbers)}>
                  <Pen /> {t('ocrEnterProofread')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() =>
                  onOpenProofread(outputPath, outputPath.split(/[\\/]/).pop() || 'ocr.txt', result.lowConfidenceLineNumbers)}>
                  <Refresh /> {t('ocrNextLowConf')}
                </button>
              </div>
            </div>
          )}
          <pre className="ocr-result-text">{result.text}</pre>
        </div>
      )}
    </div>
  );
};

export default OcrView;
