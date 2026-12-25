import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type { PdfFormFieldInfo, PdfFormExtractFormat } from '../../../converter/pdf-form';
import ToolPanelShell from './ToolPanelShell';
import ToolOutputBanner from './ToolOutputBanner';
import ToolFileList from './ToolFileList';
import { splitBaseName } from './shared';

type FormMode = 'single' | 'batch-fill' | 'extract';

/** v3.6 阶段 1：PDF 表单（AcroForm）填写/展平、数据表批量填表与多表单汇总 */
const FormPanel: React.FC<{ initialPath?: string }> = ({ initialPath }) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<FormMode>('single');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  // 单份填写
  const [singleFile, setSingleFile] = useState('');
  const [hasXfa, setHasXfa] = useState(false);
  const [fields, setFields] = useState<PdfFormFieldInfo[]>([]);
  const [values, setValues] = useState<Record<string, string | boolean | string[]>>({});
  const [flatten, setFlatten] = useState(true);

  // 批量填表
  const [dataFile, setDataFile] = useState('');
  const [nameTemplate, setNameTemplate] = useState('form-{{index}}');
  const [packAsZip, setPackAsZip] = useState(false);

  // 批量汇总
  const [extractFiles, setExtractFiles] = useState<string[]>([]);
  const [extractFormat, setExtractFormat] = useState<PdfFormExtractFormat>('xlsx');
  const [escapeFormula, setEscapeFormula] = useState(true);

  const pickPdf = async (): Promise<string | undefined> => {
    const picked = await window.electronAPI?.selectFiles();
    return picked?.find(p => p.toLowerCase().endsWith('.pdf'));
  };

  const inspectForm = async (file: string) => {
    if (!file || !window.electronAPI) return;
    setError(null);
    setNotice(null);
    setOutputs([]);
    setBusy(true);
    try {
      const res = await window.electronAPI.pdfFormInspect(file);
      setSingleFile(file);
      setHasXfa(res.hasXfa);
      setFields(res.fields);
      const next: Record<string, string | boolean | string[]> = {};
      for (const f of res.fields) next[f.name] = f.value;
      setValues(next);
      if (res.hasXfa && res.fields.length === 0) {
        setNotice(t('pdfFormXfaNotice'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadForm = async () => {
    const file = await pickPdf();
    if (file) await inspectForm(file);
  };

  // v3.7 阶段 3：「继续处理」预填路径自动加载表单字段
  useEffect(() => {
    if (initialPath && /\.pdf$/i.test(initialPath)) void inspectForm(initialPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPath]);

  const handleFillSingle = async () => {
    if (!singleFile || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath(`${splitBaseName(singleFile)}-filled.pdf`, ['pdf']);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.pdfFormFill({ inputPath: singleFile, outputPath: out, values, flatten });
      setOutputs([res.outputPath]);
      setNotice(t('pdfFormFillDone', { count: res.filledCount }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBatchFill = async () => {
    if (!singleFile || !dataFile || !window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (!dir) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.pdfFormBatchFill({
        templatePath: singleFile,
        dataPath: dataFile,
        outputDir: dir,
        nameTemplate,
        flatten,
        packAsZip
      });
      setOutputs(res.zipPath ? [res.zipPath, ...res.outputs] : res.outputs);
      setNotice(t('pdfFormBatchDone', { count: res.generated }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExtract = async () => {
    if (extractFiles.length === 0 || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath(`pdf-forms-summary.${extractFormat}`, [extractFormat]);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.pdfFormExtract({
        inputPaths: extractFiles,
        outputPath: out,
        format: extractFormat,
        escapeFormulaInjection: escapeFormula
      });
      setOutputs([res.outputPath]);
      setNotice(t('pdfFormExtractDone', { count: res.fileCount, cols: res.columns.length }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolPanelShell
      title={t('pdfFormTab')}
      desc={t('pdfFormDesc')}
      actions={(
        mode === 'single' ? (
          <button type="button" className="btn btn-primary" disabled={busy || !singleFile || fields.length === 0} onClick={() => void handleFillSingle()}>
            {t('pdfFormRunFill')}
          </button>
        ) : mode === 'batch-fill' ? (
          <button type="button" className="btn btn-primary" disabled={busy || !singleFile || !dataFile} onClick={() => void handleBatchFill()}>
            {t('pdfFormRunBatch')}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={busy || extractFiles.length === 0} onClick={() => void handleExtract()}>
            {t('pdfFormRunExtract')}
          </button>
        )
      )}
    >
      <div className="tabs" role="tablist" style={{ marginBottom: 12 }}>
        {(['single', 'batch-fill', 'extract'] as FormMode[]).map(m => (
          <div
            key={m}
            role="tab"
            aria-selected={mode === m}
            className={`tab ${mode === m ? 'active' : ''}`}
            onClick={() => { setMode(m); setError(null); setNotice(null); }}
          >
            {m === 'single' ? t('pdfFormModeSingle') : m === 'batch-fill' ? t('pdfFormModeBatch') : t('pdfFormModeExtract')}
          </div>
        ))}
      </div>

      {(mode === 'single' || mode === 'batch-fill') && (
        <div className="tool-field-row" style={{ alignItems: 'center' }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void handleLoadForm()}>
            {t('pdfFormSelectTemplate')}
          </button>
          <span className="doc-tools-path" title={singleFile}>{singleFile || t('pdfFormNoFile')}</span>
        </div>
      )}

      {mode === 'single' && fields.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto', marginTop: 10 }}>
          {fields.map(field => (
            <label key={field.name} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ minWidth: 140, fontSize: 13 }}>{field.name}</span>
              {field.kind === 'checkbox' ? (
                <input
                  type="checkbox"
                  checked={Boolean(values[field.name])}
                  onChange={e => setValues(prev => ({ ...prev, [field.name]: e.target.checked }))}
                />
              ) : (field.kind === 'dropdown' || field.kind === 'radio') && field.options?.length ? (
                <select
                  className="select"
                  value={String(values[field.name] ?? '')}
                  onChange={e => setValues(prev => ({ ...prev, [field.name]: e.target.value }))}
                >
                  <option value="">—</option>
                  {field.options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </select>
              ) : (
                <input
                  className="input"
                  style={{ flex: 1 }}
                  value={Array.isArray(values[field.name]) ? (values[field.name] as string[]).join(', ') : String(values[field.name] ?? '')}
                  onChange={e => setValues(prev => ({ ...prev, [field.name]: e.target.value }))}
                />
              )}
            </label>
          ))}
        </div>
      )}

      {mode === 'batch-fill' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
          <div className="tool-field-row" style={{ alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const files = await window.electronAPI?.selectFiles();
                const picked = files?.find(p => /\.(xlsx|csv|json)$/i.test(p));
                if (picked) setDataFile(picked);
              }}
            >{t('pdfFormSelectData')}</button>
            <span className="doc-tools-path" title={dataFile}>{dataFile || t('pdfFormNoData')}</span>
          </div>
          <label>
            {t('mailMergeNameTemplate')}
            <input className="input" value={nameTemplate} onChange={e => setNameTemplate(e.target.value)} />
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={packAsZip} onChange={e => setPackAsZip(e.target.checked)} />
            <span>{t('mailMergePackZip')}</span>
          </label>
        </div>
      )}

      {(mode === 'single' || mode === 'batch-fill') && (
        <label className="checkbox-label" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={flatten} onChange={e => setFlatten(e.target.checked)} />
          <span>{t('pdfFormFlattenLabel')}</span>
        </label>
      )}

      {mode === 'extract' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="tool-field-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const picked = await window.electronAPI?.selectFiles();
                const pdfs = (picked || []).filter(p => p.toLowerCase().endsWith('.pdf'));
                if (pdfs.length > 0) setExtractFiles(prev => Array.from(new Set([...prev, ...pdfs])));
              }}
            >{t('pdfSelectFiles')}</button>
            {extractFiles.length > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setExtractFiles([])}>
                {t('toolClear')}
              </button>
            )}
          </div>
          {extractFiles.length > 0 && (
            <ToolFileList t={t} files={extractFiles} onRemove={i => setExtractFiles(prev => prev.filter((_, idx) => idx !== i))} />
          )}
          <div className="tool-field-row">
            <label>
              {t('mailMergeTarget')}
              <select className="select" value={extractFormat} onChange={e => setExtractFormat(e.target.value as PdfFormExtractFormat)}>
                <option value="xlsx">XLSX</option>
                <option value="csv">CSV (UTF-8 BOM)</option>
                <option value="json">JSON</option>
              </select>
            </label>
            <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
              <input type="checkbox" checked={escapeFormula} onChange={e => setEscapeFormula(e.target.checked)} />
              <span>{t('tableEscapeFormula')}</span>
            </label>
          </div>
        </div>
      )}

      {hasXfa && notice && <div className="tool-notice" style={{ marginTop: 10 }}>{notice}</div>}
      {!hasXfa && notice && <div style={{ marginTop: 10, fontSize: 13, color: 'var(--color-primary)' }}>{notice}</div>}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </ToolPanelShell>
  );
};

export default FormPanel;
