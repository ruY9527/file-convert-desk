import React, { useCallback, useEffect, useState } from 'react';
import type { PluginDescriptor } from '../../types/plugin';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { useDialogs } from './DialogProvider';
import { Shield, Refresh, Folder, Alert } from './Icons';

/** v3.0 阶段 3：设置 → 插件信任管理。新插件默认禁用，启用前显示风险提示并二次确认。 */
const PluginsPanel: React.FC = () => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { confirm } = useDialogs();
  const [plugins, setPlugins] = useState<PluginDescriptor[]>([]);

  const refresh = useCallback(async () => {
    if (!window.electronAPI) return;
    setPlugins(await window.electronAPI.pluginList());
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const toggleEnabled = async (plugin: PluginDescriptor, enable: boolean) => {
    if (!window.electronAPI) return;
    if (enable) {
      const ok = await confirm(t('pluginConfirmEnable', { name: plugin.name }), {
        title: t('pluginTitle'),
        confirmText: t('pluginEnable')
      });
      if (!ok) return;
    }
    setPlugins(await window.electronAPI.pluginSetEnabled(plugin.id, enable));
  };

  const safeMode = async () => {
    if (!window.electronAPI) return;
    setPlugins(await window.electronAPI.pluginDisableAll());
    toast(t('pluginSafeModeDone'), 'info');
  };

  return (
    <div className="card plugins-panel">
      <div className="section-head">
        <div>
          <div className="section-title">{t('pluginTitle')}</div>
          <div className="section-subtitle">{t('pluginDefaultDisabled')}</div>
        </div>
        <div className="section-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void refresh()}>
            <Refresh /> {t('pluginRefresh')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void window.electronAPI?.pluginOpenDir()}>
            <Folder /> {t('pluginOpenDir')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void safeMode()}>
            <Shield /> {t('pluginSafeMode')}
          </button>
        </div>
      </div>

      <div className="plugin-risk-banner">
        <Alert />
        <span>{t('pluginRiskWarning')}</span>
      </div>

      {plugins.length === 0 ? (
        <div className="empty-hint">{t('pluginEmpty')}</div>
      ) : (
        <div className="plugin-list">
          {plugins.map(plugin => (
            <div key={plugin.id} className="plugin-item">
              <div className="plugin-item-main">
                <div className="plugin-item-title">{plugin.name} <span className="plugin-item-version">v{plugin.version || '—'}</span></div>
                <div className="plugin-item-meta">
                  <span className="plugin-item-kind">
                    {t(plugin.kind === 'post-processor' ? 'pluginKindPostProcessor' : 'pluginKindConverter')}
                  </span>
                  <span>·</span>
                  <span>{plugin.id}</span>
                  <span>·</span>
                  <span className={plugin.enabled ? 'plugin-state-on' : 'plugin-state-off'}>
                    {t(plugin.enabled ? 'pluginEnabled' : 'pluginDisabled')}
                  </span>
                </div>
                {plugin.description && <div className="plugin-item-desc">{plugin.description}</div>}
                {plugin.error && <div className="plugin-item-error">{t('pluginError', { error: plugin.error })}</div>}
              </div>
              <div className="plugin-item-actions">
                <button
                  type="button"
                  className={`btn btn-sm ${plugin.enabled ? 'btn-secondary' : 'btn-primary'}`}
                  disabled={!!plugin.error}
                  onClick={() => void toggleEnabled(plugin, !plugin.enabled)}
                >{t(plugin.enabled ? 'pluginDisable' : 'pluginEnable')}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default PluginsPanel;
