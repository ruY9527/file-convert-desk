import React, { useEffect, useState } from 'react';
import { AppSettings, ConversionPreset, WatchFolderRule } from '../../types';
import type { ConversionWorkflow } from '../../main/workflow-store';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';

interface WatchFolderPanelProps {
  settings: AppSettings;
  presets: ConversionPreset[];
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  onPresetsChanged?: () => void;
  standalone?: boolean;
}

/** 热文件夹自动转换规则管理；规则启用前由主进程校验输入/输出目录防死循环 */
const WatchFolderPanel: React.FC<WatchFolderPanelProps> = ({
  settings, presets, onSettingsChange, standalone
}) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [rules, setRules] = useState<WatchFolderRule[]>(settings.watchFolders);
  const [workflows, setWorkflows] = useState<ConversionWorkflow[]>([]);

  useEffect(() => {
    setRules(settings.watchFolders);
  }, [settings.watchFolders]);

  useEffect(() => {
    window.electronAPI?.workflowsList().then(setWorkflows).catch(() => {});
  }, []);

  const updateRule = (index: number, patch: Partial<WatchFolderRule>) => {
    setRules(prev => prev.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
  };

  const addRule = () => {
    setRules(prev => [
      ...prev,
      {
        id: `watch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        enabled: false,
        inputDir: '',
        outputDir: '',
        presetId: presets[0]?.id || ''
      }
    ]);
  };

  const removeRule = (index: number) => {
    setRules(prev => prev.filter((_, i) => i !== index));
  };

  const chooseDir = async (index: number, field: 'inputDir' | 'outputDir') => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.selectFolder();
    if (dir) updateRule(index, { [field]: dir });
  };

  const applyRules = async () => {
    if (!window.electronAPI || saving) return;
    setSaving(true);
    try {
      const res = await window.electronAPI.watchApplyRules(rules);
      onSettingsChange({ watchFolders: res.rules });
      if (res.errors.length > 0) toast(res.errors.join('\n'), 'warning');
    } finally {
      setSaving(false);
    }
  };

  const stopAll = async () => {
    if (!window.electronAPI) return;
    const next = await window.electronAPI.watchStopAll();
    onSettingsChange({ watchFolders: next });
  };

  const body = (
    <div style={standalone ? undefined : { paddingTop: '12px' }}>
        {rules.length === 0 && <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>{t('watcherEmpty')}</div>}
        {rules.map((rule, index) => (
          <div key={rule.id} style={{ border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '10px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={e => updateRule(index, { enabled: e.target.checked })}
                />
                {t('watcherEnabled')}
              </label>
              <span style={{ flex: 1 }} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => removeRule(index)}>
                {t('watcherRemove')}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span style={{ fontSize: '12px', width: '80px', flexShrink: 0 }}>{t('watcherInputDir')}</span>
              <input className="input" type="text" value={rule.inputDir} readOnly style={{ flex: 1, minWidth: 0 }} placeholder="…" />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => chooseDir(index, 'inputDir')}>
                {t('chooseFolder')}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span style={{ fontSize: '12px', width: '80px', flexShrink: 0 }}>{t('watcherOutputDir')}</span>
              <input className="input" type="text" value={rule.outputDir} readOnly style={{ flex: 1, minWidth: 0 }} placeholder="…" />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => chooseDir(index, 'outputDir')}>
                {t('chooseFolder')}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', width: '80px', flexShrink: 0 }}>{t('automationActionMode')}</span>
              <select
                className="select"
                value={rule.actionType || 'preset'}
                onChange={e => {
                  const mode = e.target.value === 'workflow' ? 'workflow' : 'preset';
                  updateRule(index, {
                    actionType: mode,
                    ...(mode === 'workflow' && !rule.workflowId ? { workflowId: workflows[0]?.id || '' } : {})
                  });
                }}
                style={{ width: '130px' }}
              >
                <option value="preset">{t('automationModePreset')}</option>
                <option value="workflow">{t('automationModeWorkflow')}</option>
              </select>
              {(rule.actionType || 'preset') === 'workflow' ? (
                <select
                  className="select"
                  value={rule.workflowId || ''}
                  onChange={e => updateRule(index, { workflowId: e.target.value })}
                  style={{ flex: 1, minWidth: 140 }}
                >
                  <option value="">{t('workflowNone')}</option>
                  {workflows.map(wf => (
                    <option key={wf.id} value={wf.id}>{wf.name}</option>
                  ))}
                </select>
              ) : (
                <select
                  className="select"
                  value={rule.presetId}
                  onChange={e => updateRule(index, { presetId: e.target.value })}
                  style={{ flex: 1, minWidth: 140 }}
                >
                  {presets.map(preset => (
                    <option key={preset.id} value={preset.id}>{preset.name}</option>
                  ))}
                </select>
              )}
            </div>
          </div>
        ))}

        <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={addRule}>{t('watcherAdd')}</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={applyRules} disabled={saving || rules.length === 0}>
            {t('watcherApply')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={stopAll} disabled={rules.length === 0}>
            {t('watcherStopAll')}
          </button>
        </div>
    </div>
  );

  if (standalone) return body;
  return (
    <details className="settings-section">
      <summary style={{ cursor: 'pointer', fontSize: '13px', color: 'var(--text-secondary)' }}>
        {t('watcherTitle')}
      </summary>
      {body}
    </details>
  );
};

export default WatchFolderPanel;
