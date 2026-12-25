import React, { useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type { ExtractPdfAnnotationsResult } from '../../../converter/pdf-annotations';
import ToolPanelShell from './ToolPanelShell';
import ToolOutputBanner from './ToolOutputBanner';
import { splitBaseName } from './shared';

/** v3.8 阶段 1：PDF 批注与超链接离线提取面板 */
const AnnotationsPanel: React.FC = () => {
  const { t } = useTranslation();
  const [filePath, setFilePath] = useState('');
  const [format, setFormat] = useState<'md' | 'csv' | 'json'>('md');
  const [includeLinks, setIncludeLinks] = useState(true);
  const [pageRanges, setPageRanges] = useState('');
  const [result, setResult] = useState<ExtractPdfAnnotationsResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pickPdf = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const pdf = picked?.find(p => p.toLowerCase().endsWith('.pdf'));
    if (pdf) {
      setFilePath(pdf);
      setResult(null);
      setOutputs([]);
      setError(null);
    }
  };

  const handleExtract = async (exportFile: boolean) => {
    if (!filePath || !window.electronAPI) return;
    let outputPath: string | undefined;
    if (exportFile) {
      outputPath = await window.electronAPI.selectSavePath(`${splitBaseName(filePath)}-annotations.${format}`, [format]);
      if (!outputPath) return;
    }
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.pdfExtractAnnotations({
        inputPath: filePath,
        pageRanges: pageRanges.trim() || undefined,
        includeLinks,
        format,
        outputPath
      });
      setResult(res);
      if (res.outputPath) setOutputs([res.outputPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolPanelShell
      title={t('pdfAnnotationsTab')}
      desc={t('pdfAnnotationsDesc')}
      actions={(
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-primary" disabled={busy || !filePath} onClick={() => void handleExtract(false)}>
            {t('pdfAnnotationsPreview')}
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy || !filePath} onClick={() => void handleExtract(true)}>
            {t('pdfAnnotationsExport')}
          </button>
        </div>
      )}
    >
      <div className="tool-field-row" style={{ alignItems: 'center' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickPdf()}>
          {t('pdfFormSelectTemplate')}
        </button>
        <span className="doc-tools-path" title={filePath}>{filePath || t('pdfFormNoFile')}</span>
      </div>

      <div className="tool-field-row" style={{ marginTop: 10 }}>
        <label style={{ flex: 1 }}>
          {t('ocrPdfRange')}
          <input className="input" value={pageRanges} placeholder="1-10" onChange={e => setPageRanges(e.target.value)} />
        </label>
        <label>
          {t('mailMergeTarget')}
          <select className="select" value={format} onChange={e => setFormat(e.target.value as 'md' | 'csv' | 'json')}>
            <option value="md">Markdown</option>
            <option value="csv">CSV (UTF-8 BOM)</option>
            <option value="json">JSON</option>
          </select>
        </label>
        <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
          <input type="checkbox" checked={includeLinks} onChange={e => setIncludeLinks(e.target.checked)} />
          <span>{t('pdfAnnotationsIncludeLinks')}</span>
        </label>
      </div>

      {result && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13, marginBottom: 8, color: 'var(--color-primary)' }}>
            {t('pdfAnnotationsSummary', { count: result.annotations.length, pages: result.totalPages })}
          </div>
          {result.annotations.length > 0 && (
            <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {result.annotations.slice(0, 100).map((item, idx) => (
                <div key={idx} className="tool-picker-card" style={{ padding: '8px 10px', fontSize: 12 }}>
                  <strong>P{item.page} · {item.kind}</strong>
                  {item.author ? <span style={{ color: 'var(--text-muted)', marginLeft: 6 }}>{item.author}</span> : null}
                  <div style={{ marginTop: 2 }}>{item.url || item.contents || '—'}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </ToolPanelShell>
  );
};

export default AnnotationsPanel;
