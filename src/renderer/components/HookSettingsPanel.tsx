import React, { useState } from 'react';
import { HookConfig } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { useDialogs } from './DialogProvider';
import { Settings } from './Icons';

interface HookSettingsPanelProps {
  config: HookConfig;
  onChange: (next: HookConfig) => void;
}

/** 可选后处理脚本钩子设置：默认完全关闭，开启前必须显式确认安全风险 */
const HookSettingsPanel: React.FC<HookSettingsPanelProps> = ({ config, onChange }) => {
  const { t } = useTranslation();
  const { confirm } = useDialogs();
  const [open, setOpen] = useState(false);

  const chooseScript = async () => {
    if (!window.electronAPI) return;
    const path = await window.electronAPI.selectScriptPath();
    if (path) onChange({ ...config, scriptPath: path });
  };

  const toggleEnabled = async () => {
    if (!config.enabled) {
      if (!config.scriptPath.trim()) {
        await chooseScript();
        return;
      }
      const ok = await confirm(t('hookRiskConfirm'), { title: t('hookTitle') });
      if (ok) onChange({ ...config, enabled: true });
    } else {
      onChange({ ...config, enabled: false });
    }
  };

  return (
    <div className="hook-panel">
      <button type="button" className="quick-panel-header" onClick={() => setOpen(prev => !prev)} aria-expanded={open}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Settings /> {t('hookTitle')}</span>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="hook-panel-body" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
          <div style={{ marginBottom: '10px', lineHeight: 1.7 }}>{t('hookHint')}</div>
          <div style={{ marginBottom: '10px', color: config.enabled ? 'var(--color-warning)' : 'var(--text-muted)' }}>
            {config.enabled ? t('hookStatusOn') : t('hookStatusOff')}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void chooseScript()}>
              {t('hookSelectScript')}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${config.enabled ? 'btn-secondary' : 'btn-primary'}`}
              onClick={() => void toggleEnabled()}
            >
              {config.enabled ? t('hookDisable') : t('hookEnable')}
            </button>
          </div>
          {config.scriptPath && (
            <div style={{ wordBreak: 'break-all', color: 'var(--text-muted)', marginBottom: '6px' }}>
              {t('hookSelected', { path: config.scriptPath })}
            </div>
          )}
          <div style={{ color: 'var(--text-muted)' }}>{t('hookArgs')}</div>
        </div>
      )}
    </div>
  );
};

export default HookSettingsPanel;
