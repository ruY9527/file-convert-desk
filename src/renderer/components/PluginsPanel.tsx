import React, { useCallback, useEffect, useState } from 'react';
import type { PluginConfigField, PluginDescriptor } from '../../types/plugin';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { useDialogs } from './DialogProvider';
import { Shield, Refresh, Folder, Alert, Upload } from './Icons';

/** 单个插件的 configSchema 动态表单（值经主进程按 schema 规范化保存） */
const PluginConfigForm: React.FC<{
  plugin: PluginDescriptor;
  onSaved: (plugins: PluginDescriptor[]) => void;
}> = ({ plugin, onSaved }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const schema: PluginConfigField[] = plugin.configSchema || [];
  const [values, setValues] = useState<Record<string, string | number | boolean>>(() => {
    const initial: Record<string, string | number | boolean> = {};
    for (const field of schema) {
      const existing = plugin.config?.[field.key];
      if (existing !== undefined) initial[field.key] = existing;
      else if (field.default !== undefined) initial[field.key] = field.default;
      else if (field.type === 'boolean') initial[field.key] = false;
      else if (field.type === 'number') initial[field.key] = field.min ?? 0;
      else if (field.type === 'select') initial[field.key] = field.options?.[0]?.value || '';
      else initial[field.key] = '';
    }
    return initial;
  });
  const [saving, setSaving] = useState(false);

  const update = (key: string, value: string | number | boolean) => {
    setValues(prev => ({ ...prev, [key]: value }));
  };

  const save = async () => {
    if (!window.electronAPI) return;
    setSaving(true);
    try {
      const list = await window.electronAPI.pluginConfigSave(plugin.id, values);
      onSaved(list);
      toast(t('pluginConfigSaved'), 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="plugin-config-form">
      {schema.map(field => (
        <div key={field.key} className="plugin-config-field">
          <label className="doc-tools-label" htmlFor={`plugin-cfg-${plugin.id}-${field.key}`}>
            {field.label}
          </label>
          {field.type === 'boolean' ? (
            <input
              id={`plugin-cfg-${plugin.id}-${field.key}`}
              type="checkbox"
              checked={Boolean(values[field.key])}
              onChange={e => update(field.key, e.target.checked)}
            />
          ) : field.type === 'select' ? (
            <select
              id={`plugin-cfg-${plugin.id}-${field.key}`}
              className="select select-sm"
              value={String(values[field.key] ?? '')}
              onChange={e => update(field.key, e.target.value)}
            >
              {(field.options || []).map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          ) : field.type === 'number' ? (
            <input
              id={`plugin-cfg-${plugin.id}-${field.key}`}
              type="number"
              className="input input-sm"
              min={field.min}
              max={field.max}
              step={field.step ?? 1}
              value={Number(values[field.key] ?? 0)}
              onChange={e => update(field.key, Number(e.target.value))}
              style={{ width: '120px' }}
            />
          ) : (
            <input
              id={`plugin-cfg-${plugin.id}-${field.key}`}
              type="text"
              className="input input-sm"
              placeholder={field.placeholder}
              value={String(values[field.key] ?? '')}
              onChange={e => update(field.key, e.target.value)}
            />
          )}
          {field.description && <span className="plugin-config-desc">{field.description}</span>}
        </div>
      ))}
      <div className="plugin-config-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => void save()}>
          {t('pluginConfigSave')}
        </button>
      </div>
    </div>
  );
};

/** v3.0 阶段 3：设置 → 插件信任管理；v3.4 增加一键导入与 configSchema 动态表单。 */
const PluginsPanel: React.FC = () => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { confirm } = useDialogs();
  const [plugins, setPlugins] = useState<PluginDescriptor[]>([]);
  const [configOpenId, setConfigOpenId] = useState<string | null>(null);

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

  const importPlugin = async (kind: 'zip' | 'dir') => {
    if (!window.electronAPI) return;
    try {
      const imported = kind === 'zip'
        ? await window.electronAPI.pluginImportZip()
        : await window.electronAPI.pluginImportDir();
      if (!imported) return;
      toast(t('pluginImported', { name: imported.name }), 'success');
      const list = await window.electronAPI.pluginList();
      setPlugins(list);
      if (imported.configSchema && imported.configSchema.length > 0) setConfigOpenId(imported.id);
    } catch (error) {
      toast(t('pluginImportFailed', { error: error instanceof Error ? error.message : String(error) }), 'error');
    }
  };

  return (
    <div className="card plugins-panel">
      <div className="section-head">
        <div>
          <div className="section-title">{t('pluginTitle')}</div>
          <div className="section-subtitle">{t('pluginDefaultDisabled')}</div>
          <div className="section-subtitle">{t('pluginImportHint')}</div>
        </div>
        <div className="section-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void importPlugin('zip')}>
            <Upload /> {t('pluginImportZip')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void importPlugin('dir')}>
            <Folder /> {t('pluginImportDir')}
          </button>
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
                {plugin.enabled && !plugin.error && (
                  plugin.health && plugin.health.calls > 0 ? (
                    <div className="plugin-health" title={plugin.health.lastError || ''}>
                      <span className={`plugin-health-badge${plugin.health.failed > 0 ? ' has-failure' : ''}`}>
                        {t('pluginHealthSummary', {
                          calls: plugin.health.calls,
                          failed: plugin.health.failed,
                          avgMs: plugin.health.avgMs
                        })}
                      </span>
                      {plugin.health.lastError && (
                        <span className="plugin-health-error">
                          {t('pluginHealthLastError', { error: plugin.health.lastError })}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="plugin-health">
                      <span className="plugin-health-badge">{t('pluginHealthIdle')}</span>
                    </div>
                  )
                )}
                {plugin.error && <div className="plugin-item-error">{t('pluginError', { error: plugin.error })}</div>}
                {plugin.configSchema && plugin.configSchema.length > 0 && configOpenId === plugin.id && (
                  <PluginConfigForm
                    key={`${plugin.id}:${JSON.stringify(plugin.config || {})}`}
                    plugin={plugin}
                    onSaved={list => setPlugins(list)}
                  />
                )}
              </div>
              <div className="plugin-item-actions">
                {plugin.configSchema && plugin.configSchema.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setConfigOpenId(prev => prev === plugin.id ? null : plugin.id)}
                  >{t('pluginConfig')}</button>
                )}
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
