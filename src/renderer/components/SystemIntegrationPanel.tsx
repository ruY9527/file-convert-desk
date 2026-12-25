import React, { useEffect, useState } from 'react';
import { AppSettings } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import type { BundleConflictPolicy, BundleImportPreview } from '../../main/bundle-service';
import ShortcutSettingsPanel from './ShortcutSettingsPanel';

interface SystemIntegrationPanelProps {
  settings: AppSettings;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  standalone?: boolean;
  mode?: 'integration' | 'diagnostics';
}

/** 可选系统集成：迷你悬浮窗全局快捷键（默认关闭）与 Windows 用户级右键菜单（默认关闭） */
const SystemIntegrationPanel: React.FC<SystemIntegrationPanelProps> = ({ settings, onSettingsChange, standalone, mode }) => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<string | null>(null);
  const [bundlePath, setBundlePath] = useState<string | null>(null);
  const [bundlePreviewData, setBundlePreviewData] = useState<BundleImportPreview | null>(null);
  const [conflictPolicy, setConflictPolicy] = useState<BundleConflictPolicy>('skip');

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.onMiniShortcutStatus(res => setStatus(res.message));
    window.electronAPI.onContextMenuStatus(res => setStatus(res.message));
  }, []);

  const applyShortcut = (value: string) => {
    onSettingsChange({ miniWindowShortcut: value.trim() || undefined });
  };

  const handleExportDiagnostics = async () => {
    const out = await window.electronAPI?.exportDiagnostics();
    if (out) setStatus(`${t('diagnosticsExported')}：${out}`);
  };
  const handleExportBackup = async () => {
    const out = await window.electronAPI?.exportBackup();
    if (out) setStatus(`${t('backupExported')}：${out}`);
  };
  const handleImportBackup = async () => {
    const res = await window.electronAPI?.importBackup();
    if (!res) return;
    setStatus(res.ok ? `${t('backupImported')}（${res.backedUpFiles.length}）` : `${t('backupImportFailed')}：${res.error || ''}`);
  };
  const handleExportBundle = async () => {
    const out = await window.electronAPI?.selectSavePath('team-workspace.fcd-bundle.json', ['json']);
    if (!out || !window.electronAPI) return;
    try {
      await window.electronAPI.bundleExport(out);
      setStatus(`${t('bundleExported')}：${out}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };
  const handlePreviewBundle = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const target = picked?.[0];
    if (!target || !window.electronAPI) return;
    try {
      const preview = await window.electronAPI.bundlePreview(target);
      setBundlePath(target);
      setBundlePreviewData(preview);
      setStatus(null);
    } catch (err) {
      setBundlePath(null);
      setBundlePreviewData(null);
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };
  const handleConfirmImportBundle = async () => {
    if (!bundlePath || !window.electronAPI) return;
    try {
      const res = await window.electronAPI.bundleImport(bundlePath, conflictPolicy);
      setStatus(t('bundleImportedSummary', {
        presets: res.importedPresets,
        recipes: res.importedRecipes,
        workflows: res.importedWorkflows,
        skipped: res.skippedConflicts
      }));
      setBundlePath(null);
      setBundlePreviewData(null);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const integration = (
    <>
      <label style={{ display: 'block', fontSize: '12px', marginBottom: '6px' }}>
        {t('miniWindowShortcut')}
        <input
          type="text"
          defaultValue={settings.miniWindowShortcut || ''}
          key={settings.miniWindowShortcut || 'empty'}
          onBlur={e => applyShortcut(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') applyShortcut((e.target as HTMLInputElement).value); }}
          className="input"
          placeholder="CommandOrControl+Shift+K"
          style={{ marginTop: '4px' }}
        />
      </label>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>{t('miniWindowShortcutHint')}</div>

      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
        <input
          type="checkbox"
          checked={settings.contextMenuEnabled}
          onChange={e => onSettingsChange({ contextMenuEnabled: e.target.checked })}
        />
        {t('contextMenuEnable')}
      </label>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px' }}>{t('contextMenuHint')}</div>
      <ShortcutSettingsPanel settings={settings} onSettingsChange={onSettingsChange} />
    </>
  );

  const diagnostics = (
    <>
      <div className="settings-title" style={{ marginTop: mode ? 0 : '16px' }}>{t('diagnosticsBackupTitle')}</div>
      <div className="settings-group" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportDiagnostics}>{t('exportDiagnostics')}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportBackup}>{t('exportBackup')}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleImportBackup}>{t('importBackup')}</button>
      </div>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px' }}>{t('diagnosticsBackupHint')}</div>

      <div className="settings-title" style={{ marginTop: '16px' }}>{t('bundleTitle')}</div>
      <div className="settings-group" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportBundle}>{t('bundleExport')}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handlePreviewBundle}>{t('bundleImport')}</button>
      </div>
      {bundlePreviewData && (
        <div className="tool-picker-card" style={{ marginTop: '8px', padding: '10px', fontSize: '12px' }}>
          <div style={{ marginBottom: '6px' }}>
            {t('bundlePreviewSummary', {
              newPresets: bundlePreviewData.newPresets.length,
              conflictPresets: bundlePreviewData.conflictPresets.length,
              newRecipes: bundlePreviewData.newRecipes.length,
              conflictRecipes: bundlePreviewData.conflictRecipes.length,
              newWorkflows: bundlePreviewData.newWorkflows.length,
              conflictWorkflows: bundlePreviewData.conflictWorkflows.length
            })}
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select className="select" value={conflictPolicy} onChange={e => setConflictPolicy(e.target.value as BundleConflictPolicy)}>
              <option value="skip">{t('bundleConflictSkip')}</option>
              <option value="overwrite">{t('bundleConflictOverwrite')}</option>
              <option value="rename">{t('bundleConflictRename')}</option>
            </select>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleConfirmImportBundle}>{t('bundleConfirmImport')}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setBundlePath(null); setBundlePreviewData(null); }}>{t('cancel')}</button>
          </div>
        </div>
      )}
      {status && <div style={{ fontSize: '12px', color: 'var(--color-warning)', marginTop: '8px', wordBreak: 'break-all' }}>{status}</div>}
    </>
  );

  const body = (
    <div style={standalone ? undefined : { paddingTop: '12px' }}>
      {mode === 'diagnostics' ? diagnostics : mode === 'integration' ? integration : <>{integration}{diagnostics}</>}
    </div>
  );

  if (standalone) return body;
  return (
    <details className="settings-section">
      <summary style={{ cursor: 'pointer', fontSize: '13px', color: 'var(--text-secondary)' }}>{t('systemIntegrationTitle')}</summary>
      {body}
    </details>
  );
};

export default SystemIntegrationPanel;
