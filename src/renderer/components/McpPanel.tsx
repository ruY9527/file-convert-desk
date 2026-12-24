import React, { useState } from 'react';
import type { AppSettings } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { Shield, Copy, Plus, Trash, FolderOpen } from './Icons';

interface McpPanelProps {
  settings: AppSettings;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
}

/** v3.3 阶段 3：本地 MCP Server 设置（默认关闭 + 默认空白名单 + 一键复制客户端配置） */
const McpPanel: React.FC<McpPanelProps> = ({ settings, onSettingsChange }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const mcp = settings.mcpConfig || { enabled: false, allowedDirs: [] };

  const patchMcp = (enabled: boolean, allowedDirs: string[]) => {
    onSettingsChange({ mcpConfig: { enabled, allowedDirs } });
  };

  const addDir = async () => {
    if (!window.electronAPI || busy) return;
    setBusy(true);
    try {
      const dir = await window.electronAPI.selectFolder();
      if (!dir) return;
      const next = Array.from(new Set([...mcp.allowedDirs, dir]));
      patchMcp(mcp.enabled, next);
    } finally {
      setBusy(false);
    }
  };

  const removeDir = (dir: string) => {
    patchMcp(mcp.enabled, mcp.allowedDirs.filter(d => d !== dir));
  };

  const copyConfig = async () => {
    if (!window.electronAPI) return;
    try {
      const ok = await window.electronAPI.mcpCopyClientConfig();
      toast(ok ? t('mcpConfigCopied') : t('mcpConfigFailed'), ok ? 'info' : 'error');
    } catch {
      toast(t('mcpCopyFailed'), 'error');
    }
  };

  return (
    <div className="mcp-panel">
      <div className="section-head">
        <div>
          <div className="section-title">{t('mcpTitle')}</div>
          <div className="section-subtitle">{t('mcpDesc')}</div>
        </div>
        <div className="section-actions">
          <button
            type="button"
            className={`btn btn-sm ${mcp.enabled ? 'btn-secondary' : 'btn-primary'}`}
            onClick={() => patchMcp(!mcp.enabled, mcp.allowedDirs)}
          >{t(mcp.enabled ? 'localApiDisable' : 'localApiEnable')}</button>
        </div>
      </div>

      <div className="mcp-toggle-note"><Shield /> {t('mcpEnabledHint')}</div>

      <div className="mcp-dirs-head">
        <div>
          <div className="field-label">{t('mcpAllowedDirs')}</div>
          <div className="section-subtitle">{t('mcpAllowedDirsHint')}</div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void addDir()}>
          <Plus /> {t('mcpAddDir')}
        </button>
      </div>

      {mcp.allowedDirs.length === 0 ? (
        <div className="mcp-dirs-empty">{t('mcpEmptyDirs')}</div>
      ) : (
        <div className="mcp-dirs-list">
          {mcp.allowedDirs.map(dir => (
            <div key={dir} className="mcp-dir-row">
              <FolderOpen />
              <code title={dir}>{dir}</code>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => removeDir(dir)}>
                <Trash /> {t('mcpRemoveDir')}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="mcp-config-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void copyConfig()}>
          <Copy /> {t('mcpCopyConfig')}
        </button>
      </div>
      <div className="onboarding-hint">{t('localApiRestartNote')}</div>
    </div>
  );
};

export default McpPanel;
