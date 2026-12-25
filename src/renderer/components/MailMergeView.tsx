import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  MailMergeFieldReport, MailMergeResult, MailMergeTargetFormat
} from '../../converter/mail-merge';
import { useTranslation } from '../../i18n/I18nProvider';
import { Alert, File, Folder, Upload } from './Icons';
import { useToast } from './ToastProvider';

interface MailMergeViewProps {
  /** 从全局拖拽/外部带入的文件路径（.docx/.md/.html 作模板，.xlsx/.csv/.json 作数据） */
  externalPaths?: string[];
}

const TEMPLATE_RE = /\.(docx|md|markdown|html|htm)$/i;
const DATA_RE = /\.(xlsx|xlsm|csv|json)$/i;

interface PreviewState {
  rowIndex: number;
  totalRows: number;
  fileName: string;
  preview: string;
}

/** v3.5 阶段 2：离线模板批量生成（DOCX/MD/HTML 模板 + XLSX/CSV/JSON 数据 → 批量文档） */
const MailMergeView: React.FC<MailMergeViewProps> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [templatePath, setTemplatePath] = useState('');
  const [dataPath, setDataPath] = useState('');
  const [sheetName, setSheetName] = useState('');
  const [rowRange, setRowRange] = useState('');
  const [targetFormat, setTargetFormat] = useState<MailMergeTargetFormat>('pdf');
  const [outputDir, setOutputDir] = useState('');
  const [nameTemplate, setNameTemplate] = useState('');
  const [packAsZip, setPackAsZip] = useState(false);
  const [maxRows, setMaxRows] = useState('1000');
  const [analysis, setAnalysis] = useState<{ report: MailMergeFieldReport; totalRows: number } | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [previewIndex, setPreviewIndex] = useState(1);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [taskProgress, setTaskProgress] = useState<{ current: number; total: number; percent: number } | null>(null);
  const [result, setResult] = useState<MailMergeResult | null>(null);
  const activeTaskRef = useRef('');

  const applyTemplate = (filePath: string) => {
    setTemplatePath(filePath);
    setPreviewIndex(1);
    setResult(null);
  };
  const applyData = (filePath: string) => {
    setDataPath(filePath);
    setPreviewIndex(1);
    setResult(null);
    if (!outputDir) {
      const dir = filePath.replace(/[\\/][^\\/]+$/, '');
      if (dir && dir !== filePath) setOutputDir(dir);
    }
  };

  useEffect(() => {
    if (!externalPaths || externalPaths.length === 0) return;
    const template = externalPaths.find(p => TEMPLATE_RE.test(p));
    const data = externalPaths.find(p => DATA_RE.test(p));
    if (template) applyTemplate(template);
    if (data) applyData(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPaths]);

  useEffect(() => {
    if (!window.electronAPI) return;
    return window.electronAPI.onMailMergeProgress(info => {
      if (activeTaskRef.current === info.taskId) {
        setTaskProgress({ current: info.current, total: info.total, percent: info.percent });
      }
    });
  }, []);

  const selectTemplate = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    const picked = files.find(p => TEMPLATE_RE.test(p));
    if (picked) applyTemplate(picked);
  };
  const selectData = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    const picked = files.find(p => DATA_RE.test(p));
    if (picked) applyData(picked);
  };
  const pickOutputDir = useCallback(async () => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) setOutputDir(dir);
  }, []);

  // 模板/数据变化后分析字段匹配情况（实时提示缺失字段）
  useEffect(() => {
    if (!window.electronAPI || !templatePath || !dataPath) {
      setAnalysis(null);
      setAnalyzeError(null);
      return;
    }
    let cancelled = false;
    window.electronAPI.mailMergeAnalyze({
      templatePath, dataPath, sheetName, rowRange, targetFormat
    }).then(res => {
      if (cancelled) return;
      setAnalysis({ report: res.report, totalRows: res.totalRows });
      setAnalyzeError(null);
    }).catch(error => {
      if (cancelled) return;
      setAnalysis(null);
      setAnalyzeError(error instanceof Error ? error.message : String(error));
    });
    return () => { cancelled = true; };
  }, [templatePath, dataPath, sheetName, rowRange, targetFormat]);

  // 实时行预览（输入防抖 300ms）
  useEffect(() => {
    if (!window.electronAPI || !templatePath || !dataPath) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      window.electronAPI!.mailMergePreview({
        templatePath, dataPath, sheetName, rowRange,
        rowIndex: previewIndex, nameTemplate, targetFormat
      }).then(res => {
        if (cancelled) return;
        setPreview({ rowIndex: res.rowIndex, totalRows: res.totalRows, fileName: res.fileName, preview: res.preview });
        setPreviewError(null);
      }).catch(error => {
        if (cancelled) return;
        setPreview(null);
        setPreviewError(error instanceof Error ? error.message : String(error));
      });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [templatePath, dataPath, sheetName, rowRange, previewIndex, nameTemplate, targetFormat]);

  const handleRun = async () => {
    if (!window.electronAPI || !templatePath || !dataPath || !outputDir) return;
    const taskId = `mailmerge-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    activeTaskRef.current = taskId;
    setBusy(true);
    setResult(null);
    setTaskProgress({ current: 0, total: analysis?.totalRows || 0, percent: 0 });
    try {
      const res = await window.electronAPI.mailMergeRun(taskId, {
        templatePath, dataPath, sheetName, rowRange, targetFormat, outputDir,
        nameTemplate: nameTemplate.trim() || undefined,
        packAsZip,
        maxRows: Number(maxRows) || undefined
      });
      setResult(res);
      if (res.cancelled) {
        toast(t('mailMergeCancelled', { count: res.generated }), 'warning');
      } else {
        toast(t('mailMergeDone', {
          count: res.generated,
          output: res.zipPath || res.outputs[0] || res.outputDir
        }), 'success');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      activeTaskRef.current = '';
      setBusy(false);
      setTaskProgress(null);
    }
  };

  const handleCancel = () => {
    if (window.electronAPI && activeTaskRef.current) {
      void window.electronAPI.mailMergeCancel(activeTaskRef.current);
    }
  };

  const missingFields = analysis?.report.missingInData || [];
  const canRun = Boolean(templatePath && dataPath && outputDir) && !busy && missingFields.length === 0
    && (analysis === null || analysis.totalRows > 0);

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('mailMergeHint')}</p>
        <div className="mail-merge-field">
          <span className="doc-tools-label">{t('mailMergeTemplate')}</span>
          <div className="doc-tools-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void selectTemplate()}>
              <Upload /> {t('docStatsSelect')}
            </button>
            <span className="doc-tools-path" title={templatePath}>{templatePath || t('docStatsEmpty')}</span>
          </div>
        </div>
        <div className="mail-merge-field">
          <span className="doc-tools-label">{t('mailMergeData')}</span>
          <div className="doc-tools-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void selectData()}>
              <Upload /> {t('docStatsSelect')}
            </button>
            <span className="doc-tools-path" title={dataPath}>{dataPath || t('docStatsEmpty')}</span>
          </div>
        </div>
        <div className="doc-tools-row doc-checks">
          <label className="doc-tools-label">
            {t('mailMergeSheetName')}
            <input className="input input-sm" style={{ width: 150 }} value={sheetName}
              onChange={e => setSheetName(e.target.value)} />
          </label>
          <label className="doc-tools-label">
            {t('mailMergeRowRange')}
            <input className="input input-sm" style={{ width: 110 }} value={rowRange}
              onChange={e => setRowRange(e.target.value)} placeholder="1-50" />
          </label>
          <label className="doc-tools-label">
            {t('mailMergeTarget')}
            <select className="select select-sm" style={{ width: 'auto' }} value={targetFormat}
              onChange={e => setTargetFormat(e.target.value as MailMergeTargetFormat)}>
              {(['pdf', 'docx', 'html', 'md'] as const).map(format => (
                <option key={format} value={format}>{format.toUpperCase()}</option>
              ))}
            </select>
          </label>
          <label className="doc-tools-label">
            {t('mailMergeMaxRows')}
            <input className="input input-sm" style={{ width: 84 }} type="number" min={1} max={1000}
              value={maxRows} onChange={e => setMaxRows(e.target.value)} />
          </label>
        </div>
        <div className="doc-tools-row doc-checks">
          <label className="doc-tools-label">
            {t('mailMergeNameTemplate')}
            <input className="input input-sm" style={{ width: 240 }} value={nameTemplate}
              onChange={e => setNameTemplate(e.target.value)} placeholder="row-{{index}}" />
          </label>
          <label className="doc-tools-label">
            <input type="checkbox" checked={packAsZip} onChange={e => setPackAsZip(e.target.checked)} />
            {' '}{t('mailMergePackZip')}
          </label>
        </div>
        <div className="doc-tools-row doc-checks">
          <span className="doc-tools-label">{t('pdfBatchOutputDir')}</span>
          <span className="doc-tools-path" title={outputDir}>{outputDir || t('docStatsEmpty')}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickOutputDir()}>
            <Folder /> {t('pdfBatchSelectDir')}
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!canRun} onClick={() => void handleRun()}>
            <File /> {t('mailMergeRun')}
          </button>
        </div>
        {targetFormat === 'pdf' && <div className="doc-tools-intro">{t('mailMergePdfHint')}</div>}
        <div className="doc-tools-intro">{t('mailMergeSafeHint')}</div>
      </div>

      {(analysis || analyzeError) && (
        <div className="doc-tools-body">
          {analyzeError && (
            <div className="ocr-proofread-banner"><Alert /> {analyzeError}</div>
          )}
          {analysis && missingFields.length > 0 && (
            <div className="ocr-proofread-banner">
              <Alert /> {t('mailMergeFieldsMissing', { fields: missingFields.join('、') })}
            </div>
          )}
          {analysis && missingFields.length === 0 && (
            <div className="doc-stats-banner">
              {t('mailMergeFieldsOk', { count: analysis.report.matched.length })}
              {analysis.report.unusedColumns.length > 0 && (
                <> · {t('mailMergeFieldsUnused', { fields: analysis.report.unusedColumns.join('、') })}</>
              )}
            </div>
          )}
        </div>
      )}

      {busy && taskProgress && (
        <div className="doc-tools-row doc-stats-banner">
          <span>
            {t('mailMergeProgress', {
              current: taskProgress.current, total: taskProgress.total, percent: taskProgress.percent
            })}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleCancel}>
            {t('mailMergeCancel')}
          </button>
        </div>
      )}

      <div className="mail-merge-preview-panel">
        <div className="settings-title">{t('mailMergePreviewTitle')}</div>
        {!templatePath || !dataPath ? (
          <div className="doc-tools-intro">{t('mailMergePreviewEmpty')}</div>
        ) : (
          <>
            <div className="doc-tools-row doc-checks">
              <label className="doc-tools-label">
                {t('mailMergePreviewRow')}
                <input
                  className="input input-sm"
                  style={{ width: 76 }}
                  type="number"
                  min={1}
                  max={analysis?.totalRows || undefined}
                  value={previewIndex}
                  onChange={e => setPreviewIndex(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>
              {preview && (
                <span className="doc-tools-path">
                  {t('mailMergePreviewFile', { name: preview.fileName })}
                </span>
              )}
            </div>
            {previewError && <div className="ocr-proofread-banner"><Alert /> {previewError}</div>}
            {preview && <pre className="mail-merge-preview">{preview.preview}</pre>}
          </>
        )}
      </div>

      {result && (
        <div className="ocr-result">
          <div className="doc-stats-banner">
            {t('mailMergeDone', {
              count: result.generated,
              output: result.zipPath || result.outputs[0] || result.outputDir
            })}
          </div>
          {result.truncated && (
            <div className="ocr-proofread-banner"><Alert /> {t('mailMergeMaxRows')}: {result.totalRows}</div>
          )}
          {result.outputs.length > 0 && (
            <div className="doc-tools-row">
              <span className="doc-tools-path" title={result.outputs.join('\n')}>
                {result.outputs.slice(0, 3).join(' · ')}{result.outputs.length > 3 ? ' …' : ''}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default MailMergeView;
