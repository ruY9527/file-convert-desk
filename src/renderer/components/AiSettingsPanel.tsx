import React, { useEffect, useState } from 'react';
import { AiTask, AppSettings } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';

interface AiSettingsPanelProps {
  settings: AppSettings;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
}

const TASKS: { value: AiTask; key: 'aiTaskFixOcr' | 'aiTaskStructureMd' | 'aiTaskRepairTable' | 'aiTaskSummarize' }[] = [
  { value: 'fix-ocr', key: 'aiTaskFixOcr' },
  { value: 'structure-md', key: 'aiTaskStructureMd' },
  { value: 'repair-table', key: 'aiTaskRepairTable' },
  { value: 'summarize', key: 'aiTaskSummarize' }
];

const inputStyle: React.CSSProperties = {
  flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border-default)',
  fontSize: '13px', minWidth: 0
};

/** 可选 AI 辅助排版配置；默认关闭，关闭时零网络请求，密钥经 safeStorage 加密 */
const AiSettingsPanel: React.FC<AiSettingsPanelProps> = ({ settings, onSettingsChange }) => {
  const { t } = useTranslation();
  const config = settings.aiConfig;
  const [apiKey, setApiKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [encryptionAvailable, setEncryptionAvailable] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.aiGetStatus()
      .then(status => { setHasKey(status.hasKey); setEncryptionAvailable(status.encryptionAvailable); })
      .catch(() => {});
  }, []);

  const patchConfig = (patch: Partial<AppSettings['aiConfig']>) =>
    onSettingsChange({ aiConfig: { ...config, ...patch } });

  const toggleTask = (task: AiTask) => {
    const next = config.tasks.includes(task)
      ? config.tasks.filter(item => item !== task)
      : [...config.tasks, task];
    patchConfig({ tasks: next });
  };

  const saveKey = async () => {
    if (!window.electronAPI) return;
    const res = await window.electronAPI.aiSetApiKey(apiKey);
    alert(res.message);
    if (res.saved) {
      setHasKey(!!apiKey.trim());
      setApiKey('');
    }
  };

  const clearKey = async () => {
    if (!window.electronAPI) return;
    const res = await window.electronAPI.aiSetApiKey('');
    alert(res.message);
    if (res.saved) setHasKey(false);
  };

  const testConnection = async () => {
    if (!window.electronAPI || testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await window.electronAPI.aiTestConnection();
      setTestResult(res.ok ? t('aiTestOk') : t('aiTestFail', { message: res.message }));
    } catch (error) {
      setTestResult(t('aiTestFail', { message: error instanceof Error ? error.message : '' }));
    } finally {
      setTesting(false);
    }
  };

  return (
    <details className="settings-section">
      <summary style={{ cursor: 'pointer', fontSize: '13px', color: 'var(--text-secondary)' }}>
        {t('aiTitle')}
      </summary>
      <div style={{ paddingTop: '12px' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', marginBottom: '10px' }}>
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={e => patchConfig({ enabled: e.target.checked })}
          />
          {t('aiEnable')}
        </label>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
          <span style={{ fontSize: '12px', width: '90px', flexShrink: 0 }}>{t('aiBaseUrl')}</span>
          <input
            type="text"
            value={config.baseUrl}
            onChange={e => patchConfig({ baseUrl: e.target.value })}
            placeholder="http://localhost:11434/v1"
            style={inputStyle}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
          <span style={{ fontSize: '12px', width: '90px', flexShrink: 0 }}>{t('aiModel')}</span>
          <input
            type="text"
            value={config.model}
            onChange={e => patchConfig({ model: e.target.value })}
            placeholder="qwen2.5:7b"
            style={inputStyle}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
          <span style={{ fontSize: '12px', width: '90px', flexShrink: 0 }}>{t('aiApiKey')}</span>
          <input
            type="password"
            value={apiKey}
            onChange={e => setApiKey(e.target.value)}
            placeholder={hasKey ? '••••••••' : ''}
            disabled={!encryptionAvailable}
            style={inputStyle}
          />
          <button type="button" className="btn btn-secondary btn-sm" onClick={saveKey} disabled={!encryptionAvailable}>
            {t('aiApiKeySaved')}
          </button>
          {hasKey && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={clearKey}>
              {t('aiApiKeyClear')}
            </button>
          )}
        </div>

        <div style={{ fontSize: '12px', margin: '10px 0 6px' }}>{t('aiTasks')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
          {TASKS.map(item => (
            <label key={item.value} style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
              <input type="checkbox" checked={config.tasks.includes(item.value)} onChange={() => toggleTask(item.value)} />
              {t(item.key)}
            </label>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '10px' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={testConnection} disabled={testing || !config.enabled}>
            {t('aiTestConnection')}{testing ? '…' : ''}
          </button>
          {testResult && <span style={{ fontSize: '12px', color: 'var(--color-warning)' }}>{testResult}</span>}
        </div>

        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px', lineHeight: 1.5 }}>
          {t('aiNotice')}
        </div>
      </div>
    </details>
  );
};

export default AiSettingsPanel;
