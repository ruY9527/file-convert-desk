import React, { useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { PreflightReport } from '../../converter/preflight-audit';
import ToolFileList from './pdf-tools/ToolFileList';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

/** v4.0 阶段 1：外发前合规与质量体检中心 */
const PreflightView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<string[]>(() => externalPaths || []);
  const [report, setReport] = useState<PreflightReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pickFiles = async () => {
    const picked = await window.electronAPI?.selectFiles();
    if (picked && picked.length > 0) setFiles(prev => Array.from(new Set([...prev, ...picked])));
  };

  const handleScan = async () => {
    if (files.length === 0 || !window.electronAPI) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      setReport(await window.electronAPI.preflightAudit(files));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (format: 'md' | 'html' | 'json') => {
    if (!report || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath(`preflight-report.${format}`, [format]);
    if (!out) return;
    try {
      const saved = await window.electronAPI.preflightExport(report, format, out);
      setOutputs([saved]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSafeFix = async () => {
    if (files.length === 0 || !window.electronAPI) return;
    const outDir = await window.electronAPI.selectOutputDir();
    if (!outDir) return;
    setBusy(true);
    setError(null);
    try {
      const res = await window.electronAPI.preflightFixSafe(files, outDir);
      setOutputs(res.fixedFiles);
      if (res.errors.length > 0) setError(res.errors.join('；'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('preflightIntro')}</p>
        <div className="doc-tools-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickFiles()}>{t('pdfSelectFiles')}</button>
          {files.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFiles([]); setReport(null); }}>{t('toolClear')}</button>
          )}
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || files.length === 0} onClick={() => void handleScan()}>
            {t('preflightRun')}
          </button>
          {report && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('md')}>MD</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('html')}>HTML</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('json')}>JSON</button>
              {report.findings.length > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void handleSafeFix()}>
                  {t('preflightSafeFix')}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {files.length > 0 && (
        <ToolFileList t={t} files={files} onRemove={i => setFiles(prev => prev.filter((_, idx) => idx !== i))} />
      )}

      {report && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13, marginBottom: 8, color: 'var(--color-primary)' }}>
            {t('preflightSummary', {
              total: report.totalFiles,
              passed: report.passedFiles,
              high: report.highCount,
              medium: report.mediumCount,
              low: report.lowCount
            })}
          </div>
          {report.findings.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
              {report.findings.map((f, idx) => (
                <div key={idx} className="tool-picker-card" style={{ padding: '8px 10px', fontSize: 12 }}>
                  <strong>[{f.severity.toUpperCase()}] {f.fileName}</strong>
                  <div style={{ marginTop: 2 }}>{f.message}</div>
                  <div style={{ marginTop: 2, color: 'var(--text-muted)' }}>{f.fixHint}</div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{t('preflightAllClean')}</div>
          )}
        </div>
      )}

      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default PreflightView;
