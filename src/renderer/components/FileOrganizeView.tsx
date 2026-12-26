import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { DedupeReport } from '../../converter/file-dedupe';
import type {
  BatchRenamePreview, BatchRenameRecord, BatchRenameRule
} from '../../converter/batch-rename';
import type { FilenameLintFixPlan, FilenameLintResult } from '../../converter/filename-lint';
import { formatBytes } from '../utils/file';
import ToolFileList from './pdf-tools/ToolFileList';

type OrganizeMode = 'dedupe' | 'rename' | 'lint';

/** 移入回收站后从本地报告里剔除已处理文件，并重新汇总统计 */
function pruneTrashed(report: DedupeReport, trashed: string[]): DedupeReport {
  const trashedSet = new Set(trashed.map(p => p.toLowerCase()));
  const duplicateGroups = report.duplicateGroups
    .map(group => {
      const files = group.files.filter(f => !trashedSet.has(f.path.toLowerCase()));
      return { ...group, files, reclaimableBytes: group.size * Math.max(0, files.length - 1) };
    })
    .filter(group => group.files.length >= 2);
  const duplicateFileCount = duplicateGroups.reduce((sum, g) => sum + g.files.length, 0);
  const reclaimableBytes = duplicateGroups.reduce((sum, g) => sum + g.reclaimableBytes, 0);
  return { ...report, duplicateGroups, duplicateFileCount, reclaimableBytes };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** v3.7 阶段 2：离线 SHA-256 重复文件查重与安全批量重命名（文件整理） */
const FileOrganizeView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<OrganizeMode>('dedupe');

  /* ===== 查重状态 ===== */
  const [rootDir, setRootDir] = useState('');
  const [scanning, setScanning] = useState(false);
  const [report, setReport] = useState<DedupeReport | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exported, setExported] = useState<string[]>([]);
  const [trashConfirm, setTrashConfirm] = useState(false);
  const [trashBusy, setTrashBusy] = useState(false);
  const [dedupeNotice, setDedupeNotice] = useState<string | null>(null);
  const [dedupeError, setDedupeError] = useState<string | null>(null);

  /* ===== v5.2 命名规范体检状态 ===== */
  const [lintDir, setLintDir] = useState('');
  const [lintRes, setLintRes] = useState<FilenameLintResult | null>(null);
  const [lintPlan, setLintPlan] = useState<FilenameLintFixPlan | null>(null);
  const [lintNotice, setLintNotice] = useState<string | null>(null);
  const [lintError, setLintError] = useState<string | null>(null);
  const [lintBusy, setLintBusy] = useState(false);

  /* ===== 批量重命名状态 ===== */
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

  /* ===== 查重操作 ===== */

  const pickFolder = async () => {
    const picked = await window.electronAPI?.selectFolder();
    if (picked) {
      setRootDir(picked);
      setReport(null);
      setSelected(new Set());
      setExported([]);
      setTrashConfirm(false);
      setDedupeNotice(null);
      setDedupeError(null);
    }
  };

  const handleScan = async () => {
    if (!rootDir || !window.electronAPI) return;
    setScanning(true);
    setDedupeError(null);
    setDedupeNotice(null);
    setExported([]);
    setTrashConfirm(false);
    try {
      const res = await window.electronAPI.fileDedupeScan({ rootDir });
      setReport(res);
      setSelected(new Set());
    } catch (error) {
      setDedupeError(errorText(error));
    } finally {
      setScanning(false);
    }
  };

  const toggleSelected = (filePath: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
    setTrashConfirm(false);
  };

  const handleExport = async (kind: 'sums' | 'csv') => {
    if (!report || !window.electronAPI) return;
    setDedupeError(null);
    try {
      const savePath = await window.electronAPI.selectSavePath(
        kind === 'sums' ? 'sha256sums.txt' : 'duplicates.csv',
        [kind === 'sums' ? 'txt' : 'csv']
      );
      if (!savePath) return;
      const written = await window.electronAPI.fileDedupeExport(
        kind === 'sums' ? { report, sumsPath: savePath } : { report, csvPath: savePath }
      );
      setExported(written);
    } catch (error) {
      setDedupeError(errorText(error));
    }
  };

  const handleTrash = async () => {
    if (!report || !window.electronAPI || selected.size === 0) return;
    setTrashBusy(true);
    setDedupeError(null);
    setDedupeNotice(null);
    try {
      const paths = Array.from(selected);
      const res = await window.electronAPI.fileDedupeTrash({ rootDir: report.rootDir, paths });
      if (res.trashed.length > 0) {
        setReport(prev => (prev ? pruneTrashed(prev, res.trashed) : prev));
      }
      setSelected(new Set());
      setTrashConfirm(false);
      if (res.skipped.length > 0 || res.failed.length > 0) {
        setDedupeNotice(t('organizeTrashPartial', {
          trashed: res.trashed.length, skipped: res.skipped.length, failed: res.failed.length
        }));
      } else {
        setDedupeNotice(t('organizeTrashDone', { count: res.trashed.length }));
      }
    } catch (error) {
      setDedupeError(errorText(error));
    } finally {
      setTrashBusy(false);
    }
  };

  /* ===== 批量重命名操作 ===== */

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

  const renderDedupe = (): React.ReactNode => (
    <div className="organize-pane">
      <p className="doc-tools-intro">{t('organizeDedupeHint')}</p>
      <div className="doc-tools-row" style={{ marginTop: 10 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickFolder()}>
          {t('organizeSelectFolder')}
        </button>
        {rootDir && <span className="doc-tools-path" title={rootDir}>{rootDir}</span>}
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!rootDir || scanning}
          onClick={() => void handleScan()}
        >
          {scanning ? t('organizeScanning') : report ? t('organizeScanRescan') : t('organizeScanRun')}
        </button>
      </div>

      {dedupeError && <div className="organize-error" role="alert">{dedupeError}</div>}
      {dedupeNotice && <div className="organize-notice">{dedupeNotice}</div>}

      {report && (
        <>
          <div className="organize-summary">
            <span>
              {t('organizeSummary', {
                files: report.scannedFiles,
                groups: report.duplicateGroups.length,
                dups: report.duplicateFileCount,
                size: formatBytes(report.reclaimableBytes)
              })}
            </span>
            <span className="organize-hashed">{t('organizeHashedNote', { hashed: report.hashedFiles })}</span>
          </div>
          {report.truncated && (
            <div className="organize-warn">{t('organizeTruncated', { count: report.scannedFiles })}</div>
          )}

          {report.duplicateGroups.length === 0 ? (
            <div className="doc-tools-empty">{t('organizeNoDuplicates')}</div>
          ) : (
            <>
              <div className="doc-tools-row" style={{ marginTop: 10 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('sums')}>
                  {t('organizeExportSums')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('csv')}>
                  {t('organizeExportCsv')}
                </button>
                <span className="organize-hint">{t('organizeSelectHint')}</span>
              </div>
              {exported.length > 0 && (
                <div className="organize-exported">
                  {exported.map(out => (
                    <div key={out}>{t('organizeExported', { path: out })}</div>
                  ))}
                </div>
              )}

              <div className="organize-groups">
                {report.duplicateGroups.map(group => (
                  <div key={group.hash} className="organize-group">
                    <div className="organize-group-head">
                      <code className="organize-hash">{group.hash.slice(0, 16)}…</code>
                      <span>
                        {t('organizeGroupMeta', {
                          count: group.files.length,
                          size: formatBytes(group.size),
                          reclaimable: formatBytes(group.reclaimableBytes)
                        })}
                      </span>
                    </div>
                    {group.files.map(file => (
                      <label key={file.path} className="organize-file-row">
                        <input
                          type="checkbox"
                          checked={selected.has(file.path)}
                          onChange={() => toggleSelected(file.path)}
                        />
                        <span className="organize-file-name">{file.name}</span>
                        <span className="organize-file-path" title={file.path}>{file.path}</span>
                        <span className="organize-file-size">{formatBytes(file.size)}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>

              <div className="organize-trash-bar">
                {selected.size === 0 ? (
                  <span className="organize-hint">{t('organizeNoSelection')}</span>
                ) : trashConfirm ? (
                  <>
                    <span className="organize-warn">{t('organizeTrashWarning')}</span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm organize-danger-btn"
                      disabled={trashBusy}
                      onClick={() => void handleTrash()}
                    >
                      {trashBusy ? t('organizeTrashWorking') : t('organizeTrashConfirm', { count: selected.size })}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={trashBusy}
                      onClick={() => setTrashConfirm(false)}
                    >
                      {t('organizeTrashCancel')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setTrashConfirm(true)}
                  >
                    {t('organizeTrashSelected', { count: selected.size })}
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );

  const renderRename = (): React.ReactNode => (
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
          <input
            className="input"
            value={rule.find ?? ''}
            onChange={e => patchRule({ find: e.target.value })}
          />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenameReplace')}</span>
          <input
            className="input"
            value={rule.replace ?? ''}
            onChange={e => patchRule({ replace: e.target.value })}
          />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenamePrefix')}</span>
          <input
            className="input"
            value={rule.prefix ?? ''}
            onChange={e => patchRule({ prefix: e.target.value })}
          />
        </label>
        <label className="organize-field">
          <span>{t('organizeRenameSuffix')}</span>
          <input
            className="input"
            value={rule.suffix ?? ''}
            onChange={e => patchRule({ suffix: e.target.value })}
          />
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
          <input
            type="checkbox"
            checked={rule.useRegex === true}
            onChange={e => patchRule({ useRegex: e.target.checked })}
          />
          {t('organizeRenameRegex')}
        </label>
        <label className="organize-check">
          <input
            type="checkbox"
            checked={rule.caseSensitive === true}
            onChange={e => patchRule({ caseSensitive: e.target.checked })}
          />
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

  const renderLint = (): React.ReactNode => (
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

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <div className="segment-group" role="tablist" aria-label={t('docToolsTabOrganize')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'dedupe'}
            className={`segment-btn ${mode === 'dedupe' ? 'active' : ''}`}
            onClick={() => setMode('dedupe')}
          >
            {t('organizeModeDedupe')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'rename'}
            className={`segment-btn ${mode === 'rename' ? 'active' : ''}`}
            onClick={() => setMode('rename')}
          >
            {t('organizeModeRename')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'lint'}
            className={`segment-btn ${mode === 'lint' ? 'active' : ''}`}
            onClick={() => setMode('lint')}
          >
            {t('organizeModeLint')}
          </button>
        </div>
      </div>
      {mode === 'dedupe' ? renderDedupe() : mode === 'rename' ? renderRename() : renderLint()}
    </div>
  );
};

export default FileOrganizeView;
