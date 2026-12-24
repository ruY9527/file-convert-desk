import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import type { BatchImageOcrResult, OcrResult } from '../../converter/ocr-service';
import type { OcrOutputFormat, PdfOcrResult } from '../../converter/pdf-ocr';
import { Alert, File, Pen, Refresh, Trash, Upload } from './Icons';

interface OcrViewProps {
  /** 打开预览校对态（复用 PreviewModal 编辑模式） */
  onOpenProofread: (filePath: string, fileName: string, lowConfidenceLines: number[]) => void;
  /** 由全局拖拽进入的图片路径 */
  externalPaths?: string[];
}

type OcrTab = 'image' | 'pdf' | 'batch';
type BatchOutputFormat = 'md' | 'docx' | 'txt';
type ProgressState = { current: number; total: number; percent: number };
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|bmp|tiff?)$/i;

const OcrView: React.FC<OcrViewProps> = ({ onOpenProofread, externalPaths }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [tab, setTab] = useState<OcrTab>('image');
  const [imagePath, setImagePath] = useState('');
  const [languages, setLanguages] = useState<{ code: string; size: number }[]>([]);
  const [language, setLanguage] = useState('eng');
  const [threshold, setThreshold] = useState(70);
  const [result, setResult] = useState<OcrResult | null>(null);
  const [outputPath, setOutputPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [taskProgress, setTaskProgress] = useState<ProgressState | null>(null);
  const activeTaskRef = useRef<string>('');

  // PDF OCR 状态
  const [pdfPath, setPdfPath] = useState('');
  const [pdfFormat, setPdfFormat] = useState<OcrOutputFormat>('searchable-pdf');
  const [pageRanges, setPageRanges] = useState('');
  const [pdfScale, setPdfScale] = useState<1.5 | 2>(2);
  const [pdfResult, setPdfResult] = useState<PdfOcrResult | null>(null);

  // 多图批量 OCR 状态
  const [batchPaths, setBatchPaths] = useState<string[]>([]);
  const [batchFormat, setBatchFormat] = useState<BatchOutputFormat>('md');
  const [mergeIntoSingle, setMergeIntoSingle] = useState(false);
  const [batchOutputDir, setBatchOutputDir] = useState('');
  const [batchResult, setBatchResult] = useState<BatchImageOcrResult | null>(null);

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
    if (externalPaths && externalPaths.length > 0) {
      setImagePath(externalPaths[0]);
      setTab('image');
    }
  }, [externalPaths]);
  useEffect(() => {
    if (!window.electronAPI) return undefined;
    const off = window.electronAPI.onOcrProgress(info => {
      if (!activeTaskRef.current || info.taskId !== activeTaskRef.current) return;
      setTaskProgress({
        current: info.page ?? info.index ?? 0,
        total: info.totalPages ?? info.total ?? 0,
        percent: Math.max(0, Math.min(100, info.percent || 0))
      });
    });
    return off;
  }, []);

  const handleSelectImage = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    if (files.length > 0) setImagePath(files[0]);
  };

  const handleSelectPdf = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    const picked = files.find(f => /\.pdf$/i.test(f));
    if (picked) setPdfPath(picked);
  };

  const handleSelectBatchImages = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    const images = files.filter(f => IMAGE_EXT_RE.test(f));
    if (images.length === 0) return;
    setBatchPaths(prev => Array.from(new Set([...prev, ...images])));
    if (!batchOutputDir) {
      const dir = images[0].replace(/[\\/][^\\/]+$/, '');
      if (dir && dir !== images[0]) setBatchOutputDir(dir);
    }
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

  const handleRunPdf = async () => {
    if (!window.electronAPI || !pdfPath) return;
    const taskId = `ocr-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    activeTaskRef.current = taskId;
    setBusy(true);
    setPdfResult(null);
    setTaskProgress({ current: 0, total: 0, percent: 0 });
    try {
      const res = await window.electronAPI.ocrPdfRun(taskId, pdfPath, {
        language, threshold, pageRanges, scale: pdfScale, outputFormat: pdfFormat
      });
      setPdfResult(res);
      if (res.cancelled) {
        toast(t('ocrCancelled'), 'warning');
      } else {
        toast(t('ocrDone', { output: res.outputPath }), 'success');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      activeTaskRef.current = '';
      setBusy(false);
      setTaskProgress(null);
    }
  };

  const handleRunBatch = async () => {
    if (!window.electronAPI || batchPaths.length === 0 || !batchOutputDir) return;
    const taskId = `ocr-batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    activeTaskRef.current = taskId;
    setBusy(true);
    setBatchResult(null);
    setTaskProgress({ current: 0, total: batchPaths.length, percent: 0 });
    try {
      const res = await window.electronAPI.ocrBatchRun(taskId, {
        inputPaths: batchPaths,
        language,
        threshold,
        mergeIntoSingle,
        outputFormat: batchFormat,
        outputDir: batchOutputDir
      });
      setBatchResult(res);
      if (res.cancelled) {
        toast(t('ocrCancelled'), 'warning');
      } else {
        toast(t('ocrDone', { output: res.outputs.join(', ') }), 'success');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      activeTaskRef.current = '';
      setBusy(false);
      setTaskProgress(null);
    }
  };

  const handleCancel = async () => {
    if (!window.electronAPI || !activeTaskRef.current) return;
    await window.electronAPI.ocrPdfCancel(activeTaskRef.current);
  };

  const pickBatchOutputDir = async () => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) setBatchOutputDir(dir);
  };

  const progressBanner = busy && taskProgress && (
    <div className="doc-tools-row doc-stats-banner">
      <span>
        {t('ocrProgress', {
          current: taskProgress.current,
          total: taskProgress.total,
          percent: taskProgress.percent
        })}
      </span>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCancel()}>
        {t('ocrCancel')}
      </button>
    </div>
  );

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('ocrIntro')}</p>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'image'}
            className={`tab${tab === 'image' ? ' active' : ''}`} onClick={() => setTab('image')}>
            {t('ocrImageTab')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'pdf'}
            className={`tab${tab === 'pdf' ? ' active' : ''}`} onClick={() => setTab('pdf')}>
            {t('ocrPdfTab')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'batch'}
            className={`tab${tab === 'batch' ? ' active' : ''}`} onClick={() => setTab('batch')}>
            {t('ocrBatchImages')}
          </button>
        </div>
        <div className="doc-tools-row doc-checks">
          <label className="doc-tools-label">{t('ocrLanguage')}</label>
          <select className="select select-sm" style={{ width: '160px' }} value={language}
            disabled={languages.length === 0} onChange={e => setLanguage(e.target.value)}>
            {languages.length === 0 && <option value="eng">eng</option>}
            {languages.map(lang => <option key={lang.code} value={lang.code}>{lang.code}</option>)}
          </select>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleImportLang()}>
            <Upload /> {t('ocrImportLang')}
          </button>
          <label className="doc-tools-label">{t('ocrThreshold')}</label>
          <input type="number" className="input input-sm" min={0} max={100} value={threshold}
            onChange={e => setThreshold(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} style={{ width: '72px' }} />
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

      {tab === 'image' && (
        <>
          <div className="doc-tools-row doc-checks">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSelectImage()}>
              <Upload /> {t('ocrSelectImage')}
            </button>
            <span className="doc-tools-path" title={imagePath}>{imagePath || t('docStatsEmpty')}</span>
            <button type="button" className="btn btn-primary btn-sm" disabled={!imagePath || busy} onClick={() => void handleRun()}>
              <File /> {busy ? `${t('ocrRunning')} ${progress}%` : t('ocrStart')}
            </button>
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
        </>
      )}

      {tab === 'pdf' && (
        <>
          <div className="doc-tools-row doc-checks">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSelectPdf()}>
              <Upload /> {t('ocrSelectPdf')}
            </button>
            <span className="doc-tools-path" title={pdfPath}>{pdfPath || t('docStatsEmpty')}</span>
          </div>
          <div className="doc-tools-row doc-checks">
            <label className="doc-tools-label">{t('ocrPdfOutputFormat')}</label>
            <select className="select select-sm" style={{ width: '190px' }} value={pdfFormat}
              onChange={e => setPdfFormat(e.target.value as OcrOutputFormat)}>
              <option value="searchable-pdf">{t('ocrOutputSearchablePdf')}</option>
              <option value="md">Markdown (.md)</option>
              <option value="docx">DOCX (.docx)</option>
              <option value="txt">TXT (.txt)</option>
            </select>
            <label className="doc-tools-label">{t('ocrPdfScale')}</label>
            <select className="select select-sm" style={{ width: '86px' }} value={String(pdfScale)}
              onChange={e => setPdfScale(Number(e.target.value) === 1.5 ? 1.5 : 2)}>
              <option value="1.5">1.5x</option>
              <option value="2">2x</option>
            </select>
            <label className="doc-tools-label">{t('ocrPdfRange')}</label>
            <input type="text" className="input input-sm" style={{ width: '150px' }} value={pageRanges}
              placeholder={t('ocrPdfRangeHint')} onChange={e => setPageRanges(e.target.value)} />
            <button type="button" className="btn btn-primary btn-sm" disabled={!pdfPath || busy} onClick={() => void handleRunPdf()}>
              <File /> {t('ocrPdfRun')}
            </button>
          </div>
          {progressBanner}
          {pdfResult && (
            <div className="ocr-result">
              <div className="doc-stats-banner">
                {t('ocrResultSummary', { total: pdfResult.text ? pdfResult.text.split('\n').length : 0, low: pdfResult.lowConfidenceLineNumbers.length })}
              </div>
              {pdfResult.warnings.length > 0 && (
                <div className="ocr-proofread-banner">
                  {pdfResult.warnings.map((warning, index) => (
                    <span key={index}><Alert /> {warning}</span>
                  ))}
                </div>
              )}
              {pdfResult.outputFormat !== 'searchable-pdf' && pdfResult.lowConfidenceLineNumbers.length > 0 && (
                <div className="ocr-proofread-banner">
                  <span><Alert /> {t('ocrLowConfNotice', { count: pdfResult.lowConfidenceLineNumbers.length })}</span>
                  <div className="doc-tools-row">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() =>
                      onOpenProofread(pdfResult.outputPath, pdfResult.outputPath.split(/[\\/]/).pop() || 'ocr.txt', pdfResult.lowConfidenceLineNumbers)}>
                      <Pen /> {t('ocrEnterProofread')}
                    </button>
                  </div>
                </div>
              )}
              <pre className="ocr-result-text">{pdfResult.text}</pre>
            </div>
          )}
        </>
      )}

      {tab === 'batch' && (
        <>
          <div className="doc-tools-row doc-checks">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSelectBatchImages()}>
              <Upload /> {t('ocrSelectImages')}
            </button>
            <span className="doc-tools-path">{batchPaths.length > 0 ? `${batchPaths.length}` : t('docStatsEmpty')}</span>
            <label className="doc-tools-label">{t('ocrPdfOutputFormat')}</label>
            <select className="select select-sm" style={{ width: '150px' }} value={batchFormat}
              onChange={e => setBatchFormat(e.target.value as BatchOutputFormat)}>
              <option value="md">Markdown (.md)</option>
              <option value="docx">DOCX (.docx)</option>
              <option value="txt">TXT (.txt)</option>
            </select>
            <label className="doc-tools-label">
              <input type="checkbox" checked={mergeIntoSingle} onChange={e => setMergeIntoSingle(e.target.checked)} />
              {' '}{t('ocrBatchMerge')}
            </label>
          </div>
          {batchPaths.length > 0 && (
            <div className="doc-tools-row">
              {batchPaths.map(p => (
                <span key={p} className="ocr-lang-chip" title={p}>
                  {p.split(/[\\/]/).pop()}
                  <button type="button" className="icon-btn" title={t('docMergeRemove')}
                    onClick={() => setBatchPaths(prev => prev.filter(item => item !== p))}><Trash /></button>
                </span>
              ))}
            </div>
          )}
          <div className="doc-tools-row doc-checks">
            <label className="doc-tools-label">{t('ocrBatchOutputDir')}</label>
            <span className="doc-tools-path" title={batchOutputDir}>{batchOutputDir || t('docStatsEmpty')}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickBatchOutputDir()}>
              {t('pdfBatchSelectDir')}
            </button>
            <button type="button" className="btn btn-primary btn-sm"
              disabled={batchPaths.length === 0 || !batchOutputDir || busy} onClick={() => void handleRunBatch()}>
              <File /> {busy ? t('ocrRunning') : t('ocrStart')}
            </button>
          </div>
          {progressBanner}
          {batchResult && (
            <div className="ocr-result">
              <div className="doc-stats-banner">
                {t('ocrResultSummary', { total: batchResult.text ? batchResult.text.split('\n').length : 0, low: 0 })}
              </div>
              <div className="doc-tools-row">
                {batchResult.outputs.map(out => (
                  <span key={out} className="doc-tools-path" title={out}>{out.split(/[\\/]/).pop()}</span>
                ))}
              </div>
              <pre className="ocr-result-text">{batchResult.text}</pre>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default OcrView;
