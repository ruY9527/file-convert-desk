import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type { PdfAnalysisReport } from '../../../converter/pdf-analyzer';
import ToolOutputBanner from './ToolOutputBanner';

/** v5.0：PDF 深度结构分析面板 */
const PdfAnalyzerPanel: React.FC<{ initialPath?: string }> = ({ initialPath }) => {
  const { t } = useTranslation();
  const [inputPath, setInputPath] = useState(initialPath || '');
  const [report, setReport] = useState<PdfAnalysisReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAnalyze = async (file: string) => {
    if (!file || !window.electronAPI) return;
    setInputPath(file);
    setBusy(true);
    setError(null);
    try {
      setReport(await window.electronAPI.pdfAnalyze(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialPath) void runAnalyze(initialPath);
  }, [initialPath]);

  const pickAndAnalyze = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const file = picked?.[0];
    if (file) await runAnalyze(file);
  };

  return (
    <div className="tool-panel">
      <h3>{t('pdfAnalyzerTab')}</h3>
      <div className="tool-field-row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void pickAndAnalyze()}>
          {t('pdfSelectFiles')}
        </button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{inputPath || t('toolNoFile')}</span>
      </div>
      {report && (
        <div className="tool-picker-card" style={{ marginTop: 12, padding: 12, fontSize: 13 }}>
          <div><strong>{report.fileName}</strong> · {report.pageCount}p · {report.fileSizeBytes} B</div>
          <div style={{ marginTop: 6, color: 'var(--text-muted)' }}>
            {report.sizeBuckets.map(b => `${b.sizeLabel}: ${b.count}`).join(' | ')}
          </div>
          <ul style={{ marginTop: 8, paddingLeft: 18 }}>
            {report.recommendations.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      )}
      <ToolOutputBanner t={t} error={error} outputs={[]} />
    </div>
  );
};

export default PdfAnalyzerPanel;
