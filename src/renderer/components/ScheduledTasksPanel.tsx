import React, { useEffect, useState } from 'react';
import { AppSettings, ConversionPreset, ScheduledTaskRule } from '../../types';
import type { ConversionWorkflow } from '../../main/workflow-store';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { Clock } from './Icons';

interface ScheduledTasksPanelProps {
  settings: AppSettings;
  presets: ConversionPreset[];
  onSettingsChange: (patch: Partial<AppSettings>) => void;
}

/** v2.8 阶段 4：轻量定时归档任务规则（仅应用运行期间生效，退出不留后台进程） */
const ScheduledTasksPanel: React.FC<ScheduledTasksPanelProps> = ({
  settings, presets, onSettingsChange
}) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [rules, setRules] = useState<ScheduledTaskRule[]>(settings.scheduledTasks || []);
  const [workflows, setWorkflows] = useState<ConversionWorkflow[]>([]);

  useEffect(() => {
    setRules(settings.scheduledTasks || []);
  }, [settings.scheduledTasks]);

  useEffect(() => {
    window.electronAPI?.workflowsList().then(setWorkflows).catch(() => {});
  }, []);

  const updateRule = (index: number, patch: Partial<ScheduledTaskRule>) => {
    setRules(prev => prev.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
  };

  const addRule = () => {
    setRules(prev => [
      ...prev,
      {
        id: `sch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: `定时任务 ${prev.length + 1}`,
        enabled: false,
        inputDir: '',
        outputDir: '',
        presetId: presets[0]?.id || '',
        schedule: { kind: 'daily', hour: 9, minute: 0 }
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

  const apply = () => {
    const invalid = rules.some(rule => !rule.inputDir.trim() || !rule.outputDir.trim() ||
      (!rule.enabled ? false : rule.inputDir === rule.outputDir));
    if (invalid) {
      toast(t('scheduleInvalid'), 'warning');
      return;
    }
    onSettingsChange({ scheduledTasks: rules });
    toast(t('settingsSaved'), 'info');
  };

  return (
    <div className="schedule-panel">
      <div className="doc-tools-intro">{t('scheduleRunningOnly')}</div>
      {rules.length === 0 && (
        <div className="doc-tools-empty">{t('scheduleEmpty')}</div>
      )}
      {rules.map((rule, index) => (
        <div key={rule.id} className="schedule-rule">
          <div className="schedule-rule-head">
            <label className="doc-check">
              <input
                type="checkbox"
                checked={rule.enabled}
                onChange={e => updateRule(index, { enabled: e.target.checked })}
              />
              <span className="schedule-rule-title">{t('scheduleEnabled')}</span>
            </label>
            <input
              className="input input-sm"
              style={{ flex: 1, minWidth: 0 }}
              value={rule.name}
              aria-label={t('scheduleRuleName')}
              onChange={e => updateRule(index, { name: e.target.value })}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => removeRule(index)}>
              {t('watcherRemove')}
            </button>
          </div>

          <div className="schedule-rule-row">
            <span className="schedule-label">{t('scheduleInputDir')}</span>
            <input className="input input-sm" value={rule.inputDir} readOnly style={{ flex: 1, minWidth: 0 }} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void chooseDir(index, 'inputDir')}>
              {t('chooseFolder')}
            </button>
          </div>
          <div className="schedule-rule-row">
            <span className="schedule-label">{t('scheduleOutputDir')}</span>
            <input className="input input-sm" value={rule.outputDir} readOnly style={{ flex: 1, minWidth: 0 }} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void chooseDir(index, 'outputDir')}>
              {t('chooseFolder')}
            </button>
          </div>
          <div className="schedule-rule-row">
            <span className="schedule-label">{t('scheduleKind')}</span>
            <select
              className="select select-sm schedule-select"
              value={rule.schedule.kind}
              onChange={e => updateRule(index, {
                schedule: e.target.value === 'daily'
                  ? { kind: 'daily', hour: 9, minute: 0 }
                  : { kind: 'interval', hours: 6 }
              })}
            >
              <option value="daily">{t('scheduleDaily')}</option>
              <option value="interval">{t('scheduleInterval')}</option>
            </select>
            {rule.schedule.kind === 'daily' ? (
              <div className="schedule-rule-row" style={{ marginLeft: 0 }}>
                <input
                  className="input input-sm schedule-num"
                  type="number" min={0} max={23} value={rule.schedule.hour}
                  aria-label={t('scheduleHour')}
                  onChange={e => updateRule(index, {
                    schedule: { kind: 'daily', hour: Number(e.target.value) || 0, minute: rule.schedule.kind === 'daily' ? rule.schedule.minute : 0 }
                  })}
                />
                <span className="doc-tools-label">{t('scheduleHour')}</span>
                <input
                  className="input input-sm schedule-num"
                  type="number" min={0} max={59} value={rule.schedule.minute}
                  aria-label={t('scheduleMinute')}
                  onChange={e => updateRule(index, {
                    schedule: { kind: 'daily', hour: rule.schedule.kind === 'daily' ? rule.schedule.hour : 0, minute: Number(e.target.value) || 0 }
                  })}
                />
                <span className="doc-tools-label">{t('scheduleMinute')}</span>
              </div>
            ) : (
              <>
                <input
                  className="input input-sm schedule-num"
                  type="number" min={0.1} max={720} step={0.5}
                  value={rule.schedule.hours}
                  aria-label={t('scheduleHours')}
                  onChange={e => updateRule(index, {
                    schedule: { kind: 'interval', hours: Number(e.target.value) || 1 }
                  })}
                />
                <span className="doc-tools-label">{t('scheduleHours')}</span>
              </>
            )}
          </div>
          <div className="schedule-rule-meta" style={{ flexWrap: 'wrap', gap: '6px' }}>
            <span>{t('automationActionMode')}：</span>
            <select
              className="select select-sm schedule-select"
              value={rule.actionType || 'preset'}
              onChange={e => {
                const mode = e.target.value === 'workflow' ? 'workflow' : 'preset';
                updateRule(index, {
                  actionType: mode,
                  ...(mode === 'workflow' && !rule.workflowId ? { workflowId: workflows[0]?.id || '' } : {})
                });
              }}
            >
              <option value="preset">{t('automationModePreset')}</option>
              <option value="workflow">{t('automationModeWorkflow')}</option>
            </select>
            {(rule.actionType || 'preset') === 'workflow' ? (
              <select
                className="select select-sm schedule-select"
                value={rule.workflowId || ''}
                onChange={e => updateRule(index, { workflowId: e.target.value })}
              >
                <option value="">{t('workflowNone')}</option>
                {workflows.map(wf => <option key={wf.id} value={wf.id}>{wf.name}</option>)}
              </select>
            ) : (
              <select
                className="select select-sm schedule-select"
                value={rule.presetId}
                onChange={e => updateRule(index, { presetId: e.target.value })}
              >
                {presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
              </select>
            )}
            <span style={{ marginLeft: 'auto' }}>
              {t('scheduleLastRun')}：{rule.lastRunAt ? new Date(rule.lastRunAt).toLocaleString() : t('scheduleNever')}
            </span>
          </div>
        </div>
      ))}

      <div className="doc-tools-actions" style={{ marginTop: '10px' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={addRule}>
          <Clock /> {t('scheduleAdd')}
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={apply} disabled={rules.length === 0}>
          {t('watcherApply')}
        </button>
      </div>
    </div>
  );
};

export default ScheduledTasksPanel;
