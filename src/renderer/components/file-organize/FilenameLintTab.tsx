import React, { useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type { FilenameLintFixPlan, FilenameLintResult } from '../../../converter/filename-lint';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const FilenameLintTab: React.FC = () => {
  const { t } = useTranslation();
  const [lintDir, setLintDir] = useState('');
  const [lintRes, setLintRes] = useState<FilenameLintResult | null>(null);
  const [lintPlan, setLintPlan] = useState<FilenameLintFixPlan | null>(null);
  const [lintNotice, setLintNotice] = useState<string | null>(null);
  const [lintError, setLintError] = useState<string | null>(null);
  const [lintBusy, setLintBusy] = useState(false);

  const handleRunLint = async () => {
    if (!lintDir || !window.electronAPI) return;
    setLintBusy(true);
    setLintError(null);
    setLintNotice(null);
    setLintPlan(null);
    try {
      setLintRes(await window.electronAPI.filenameLint(lintDir));
    } catch (err) {
      setLintError(errorText(err));
    } finally {
      setLintBusy(false);
    }
  };

  const handlePreviewLintFix = async () => {
    if (!lintDir || !window.electronAPI) return;
    setLintBusy(true);
    setLintError(null);
    try {
      setLintPlan(await window.electronAPI.filenameLintFixPlan(lintDir));
    } catch (err) {
      setLintError(errorText(err));
    } finally {
      setLintBusy(false);
    }
  };

  const handleApplyLintFix = async () => {
    if (!lintPlan || lintPlan.fixable.length === 0 || !window.electronAPI) return;
    setLintBusy(true);
    setLintError(null);
    setLintNotice(null);
    try {
      const res = await window.electronAPI.filenameLintApplyFix(lintPlan.fixable);
      setLintNotice(`${res.renamed.length} renamed, ${res.failed.length} failed`);
      setLintPlan(null);
      setLintRes(await window.electronAPI.filenameLint(lintDir));
    } catch (err) {
      setLintError(errorText(err));
    } finally {
      setLintBusy(false);
    }
  };

  return (
    <div className="organize-pane">
      <div className="doc-tools-row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={async () => {
            const dir = await window.electronAPI?.selectOutputDir();
            if (dir) { setLintDir(dir); setLintRes(null); setLintPlan(null); }
          }}
        >
          {t('organizeSelectFolder')}
        </button>
        {lintDir && <span className="doc-tools-path" title={lintDir}>{lintDir}</span>}
        <button type="button" className="btn btn-primary btn-sm" disabled={!lintDir || lintBusy} onClick={() => void handleRunLint()}>
          {t('organizeLintRun')}
        </button>
        {lintRes && lintRes.issueCount > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={lintBusy} onClick={() => void handlePreviewLintFix()}>
            {t('organizeLintPreviewFix')}
          </button>
        )}
      </div>
      {lintError && <div className="organize-error" role="alert">{lintError}</div>}
      {lintNotice && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--color-primary)' }}>{lintNotice}</div>}
      {lintRes && (
        <div className="tool-picker-card" style={{ marginTop: 10, padding: 10, fontSize: 12 }}>
          <div>{lintRes.scannedCount} scanned / {lintRes.issueCount} issues</div>
          {lintRes.issues.slice(0, 100).map((issue, idx) => (
            <div key={`${issue.filePath}-${idx}`} style={{ marginTop: 4 }}>
              <code>[{issue.code}]</code> {issue.fileName} — {issue.message}
            </div>
          ))}
        </div>
      )}
      {lintPlan && (
        <div className="tool-picker-card" style={{ marginTop: 10, padding: 10, fontSize: 12 }}>
          <div className="doc-tools-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <strong>{lintPlan.fixable.length} fixable / {lintPlan.skipped.length} skipped</strong>
            <button type="button" className="btn btn-primary btn-sm" disabled={lintBusy || lintPlan.fixable.length === 0} onClick={() => void handleApplyLintFix()}>
              {t('organizeLintApplyFix')}
            </button>
          </div>
          {lintPlan.fixable.map(item => (
            <div key={item.fromPath} style={{ marginTop: 3 }}>
              {item.oldName} → <strong>{item.newName}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default FilenameLintTab;
