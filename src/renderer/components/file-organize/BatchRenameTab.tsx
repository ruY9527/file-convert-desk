import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type {
  BatchRenamePreview, BatchRenameRecord, BatchRenameRule
} from '../../../converter/batch-rename';
import ToolFileList from '../pdf-tools/ToolFileList';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const BatchRenameTab: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<string[]>(() => [...(externalPaths || [])]);
  const [rule, setRule] = useState<BatchRenameRule>({
    caseMode: 'none', indexStart: 1, indexStep: 1, dateSource: 'today'
  });
  const [preview, setPreview] = useState<BatchRenamePreview | null>(null);
  const [history, setHistory] = useState<BatchRenameRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [renameNotice, setRenameNotice] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    if (!externalPaths || externalPaths.length === 0) return;
    setFiles(prev => Array.from(new Set([...prev, ...externalPaths])));
  }, [externalPaths]);

  useEffect(() => {
    let disposed = false;
    window.electronAPI?.batchRenameHistory()
      .then(records => { if (!disposed) setHistory(records || []); })
      .catch(() => { /* 忽略读取失败 */ });
    return () => { disposed = true; };
  }, []);

  const patchRule = (patch: Partial<BatchRenameRule>) => {
    setRule(prev => ({ ...prev, ...patch }));
    setPreview(null);
  };

  const pickRenameFiles = async () => {
    const picked = await window.electronAPI?.selectFiles();
    if (picked && picked.length > 0) {
      setFiles(prev => Array.from(new Set([...prev, ...picked])));
      setPreview(null);
    }
  };

  const handlePreview = async () => {
    if (!window.electronAPI) return;
    setRenameError(null);
    setRenameNotice(null);
    if (files.length === 0) {
      setRenameError(t('organizeRenameEmpty'));
      return;
    }
    setBusy(true);
    try {
      const res = await window.electronAPI.batchRenamePreview({ files, rule });
      setPreview(res);
    } catch (error) {
      setPreview(null);
      setRenameError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (!window.electronAPI || !preview || preview.readyCount === 0 || preview.errorCount > 0) return;
    setBusy(true);
    setRenameError(null);
    setRenameNotice(null);
    try {
      const res = await window.electronAPI.batchRenameExecute({ files, rule });
      if (res.records.length > 0) {
        const mapping = new Map(res.records.map(r => [r.from, r.to]));
        setFiles(prev => prev.map(f => mapping.get(f) ?? f));
        setHistory(res.records);
        setPreview(null);
        setRenameNotice(t('organizeRenameDone', { count: res.records.length }));
      }
      if (!res.ok) {
        setRenameError(res.errors.length > 0 ? res.errors.join('；') : t('organizeRenameEmpty'));
      }
    } catch (error) {
      setRenameError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!window.electronAPI) return;
    setBusy(true);
    setRenameError(null);
    setRenameNotice(null);
    try {
      const res = await window.electronAPI.batchRenameUndo();
      if (res.restored.length > 0) {
        const mapping = new Map(res.restored.map(r => [r.from, r.to]));
        setFiles(prev => prev.map(f => mapping.get(f) ?? f));
        setPreview(null);
        setRenameNotice(t('organizeRenameUndone', { count: res.restored.length }));
      }
      setHistory(res.remaining);
      if (res.restored.length === 0) {
        const reason = res.skipped[0]?.reason || res.failed[0]?.error;
        setRenameError(reason ? `${t('organizeRenameUndone', { count: 0 })}：${reason}` : t('organizeRenameUndone', { count: 0 }));
      }
    } catch (error) {
      setRenameError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="organize-pane">
      <div className="doc-tools-row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickRenameFiles()}>
          {t('organizeSelectFiles')}
        </button>
        {files.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => { setFiles([]); setPreview(null); setRenameNotice(null); }}
          >
            {t('organizeClear')}
          </button>
        )}
        {history.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            title={t('organizeRenameUndoHint')}
            onClick={() => void handleUndo()}
          >
            {t('organizeRenameUndo', { count: history.length })}
          </button>
        )}
      </div>
      {files.length === 0 && <div className="doc-tools-empty">{t('organizeRenameEmpty')}</div>}
      {files.length > 0 && (
        <ToolFileList t={t} files={files} onRemove={i => { setFiles(prev => prev.filter((_, idx) => idx !== i)); setPreview(null); }} />
      )}

      <div className="organize-rule-grid">
        <label className="organize-field">
          <span>{t('organizeRenameFind')}</span>
          <input className="input" value={rule.find ?? ''} onChange={e => patchRule({ find: e.target.value })} />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenameReplace')}</span>
          <input className="input" value={rule.replace ?? ''} onChange={e => patchRule({ replace: e.target.value })} />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenamePrefix')}</span>
          <input className="input" value={rule.prefix ?? ''} onChange={e => patchRule({ prefix: e.target.value })} />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenameSuffix')}</span>
          <input className="input" value={rule.suffix ?? ''} onChange={e => patchRule({ suffix: e.target.value })} />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenameCase')}</span>
          <select
            className="select"
            value={rule.caseMode ?? 'none'}
            onChange={e => patchRule({ caseMode: e.target.value as BatchRenameRule['caseMode'] })}
          >
            <option value="none">{t('organizeRenameCaseNone')}</option>
            <option value="upper">{t('organizeRenameCaseUpper')}</option>
            <option value="lower">{t('organizeRenameCaseLower')}</option>
            <option value="title">{t('organizeRenameCaseTitle')}</option>
          </select>
        </label>
        <label className="organize-field">
          <span>{t('organizeRenameIndexStart')}</span>
          <input
            className="input"
            type="number"
            value={rule.indexStart ?? 1}
            onChange={e => patchRule({ indexStart: Number(e.target.value) })}
          />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenameIndexStep')}</span>
          <input
            className="input"
            type="number"
            value={rule.indexStep ?? 1}
            onChange={e => patchRule({ indexStep: Number(e.target.value) })}
          />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenameDateSource')}</span>
          <select
            className="select"
            value={rule.dateSource ?? 'today'}
            onChange={e => patchRule({ dateSource: e.target.value as BatchRenameRule['dateSource'] })}
          >
            <option value="today">{t('organizeRenameDateToday')}</option>
            <option value="mtime">{t('organizeRenameDateMtime')}</option>
          </select>
        </label>
      </div>

      <div className="doc-tools-row" style={{ alignItems: 'center' }}>
        <label className="organize-check">
          <input type="checkbox" checked={rule.useRegex === true} onChange={e => patchRule({ useRegex: e.target.checked })} />
          {t('organizeRenameRegex')}
        </label>
        <label className="organize-check">
          <input type="checkbox" checked={rule.caseSensitive === true} onChange={e => patchRule({ caseSensitive: e.target.checked })} />
          {t('organizeRenameCaseSensitive')}
        </label>
        <span className="organize-hint">{t('organizeRenamePlaceholderHint')}</span>
      </div>

      <div className="doc-tools-row" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={busy || files.length === 0}
          onClick={() => void handlePreview()}
        >
          {preview ? t('organizeRenameRecheck') : t('organizeRenamePreview')}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy || !preview || preview.readyCount === 0 || preview.errorCount > 0}
          onClick={() => void handleApply()}
        >
          {t('organizeRenameApply', { count: preview?.readyCount ?? 0 })}
        </button>
      </div>

      {renameError && <div className="organize-error" role="alert">{renameError}</div>}
      {renameNotice && <div className="organize-notice">{renameNotice}</div>}

      {preview && (
        <div className="organize-preview">
          <div className="organize-preview-head">
            <strong>{t('organizeRenamePreviewTitle')}</strong>
            {preview.errorCount > 0 && (
              <span className="organize-warn">
                {t('organizeRenameConflictHint', { count: preview.errorCount })}
              </span>
            )}
          </div>
          <div className="organize-preview-table" role="table">
            <div className="organize-preview-row organize-preview-header" role="row">
              <span role="columnheader">{t('organizeRenameColOriginal')}</span>
              <span role="columnheader">{t('organizeRenameColNew')}</span>
              <span role="columnheader">{t('organizeRenameColStatus')}</span>
            </div>
            {preview.items.map(item => (
              <div
                key={`${item.index}:${item.originalPath}`}
                className={`organize-preview-row organize-status-${item.status}`}
                role="row"
              >
                <span className="organize-preview-cell" role="cell" title={item.originalPath}>{item.originalName}</span>
                <span className="organize-preview-cell" role="cell" title={item.newPath}>{item.newName}</span>
                <span className="organize-preview-cell" role="cell">
                  {item.status === 'ready' && t('organizeRenameStatusReady')}
                  {item.status === 'unchanged' && t('organizeRenameStatusUnchanged')}
                  {item.status === 'error' && `${t('organizeRenameStatusError')}：${item.error ?? ''}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default BatchRenameTab;
