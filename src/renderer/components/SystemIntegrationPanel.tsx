import React, { useEffect, useState } from 'react';
import { AppSettings } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';

interface SystemIntegrationPanelProps {
  settings: AppSettings;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
}

/** 可选系统集成：迷你悬浮窗全局快捷键（默认关闭）与 Windows 用户级右键菜单（默认关闭） */
const SystemIntegrationPanel: React.FC<SystemIntegrationPanelProps> = ({ settings, onSettingsChange }) => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<string | null>(null);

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

  return (
    <details className="settings-section">
      <summary style={{ cursor: 'pointer', fontSize: '13px', color: 'var(--text-secondary)' }}>{t('systemIntegrationTitle')}</summary>
      <div style={{ paddingTop: '12px' }}>
        <label style={{ display: 'block', fontSize: '12px', marginBottom: '6px' }}>
          {t('miniWindowShortcut')}
          <input
            type="text"
            defaultValue={settings.miniWindowShortcut || ''}
            key={settings.miniWindowShortcut || 'empty'}
            onBlur={e => applyShortcut(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') applyShortcut((e.target as HTMLInputElement).value); }}
            placeholder="CommandOrControl+Shift+K"
            style={{ width: '100%', marginTop: '4px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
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
        <div className="settings-title" style={{ marginTop: '16px' }}>{t('diagnosticsBackupTitle')}</div>
        <div className="settings-group" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportDiagnostics}>{t('exportDiagnostics')}</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportBackup}>{t('exportBackup')}</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleImportBackup}>{t('importBackup')}</button>
        </div>
        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px' }}>{t('diagnosticsBackupHint')}</div>
        {status && <div style={{ fontSize: '12px', color: 'var(--color-warning)', marginTop: '8px', wordBreak: 'break-all' }}>{status}</div>}
      </div>
    </details>
  );
};

export default SystemIntegrationPanel;
