import React, { useCallback, useEffect, useState } from 'react';
import type { LocalApiStatus } from '../../main/local-api';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { Shield, Copy, Refresh } from './Icons';

/** v3.0 阶段 4：本地回环 API 管理（默认完全关闭，开启仅监听 127.0.0.1） */
const LocalApiPanel: React.FC = () => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [status, setStatus] = useState<LocalApiStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!window.electronAPI) return;
    setStatus(await window.electronAPI.localApiStatus());
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const toggle = async (enabled: boolean) => {
    if (!window.electronAPI || busy) return;
    setBusy(true);
    try {
      setStatus(await window.electronAPI.localApiSetEnabled(enabled));
    } finally {
      setBusy(false);
    }
  };

  const copyToken = async () => {
    if (!status?.token) return;
    try {
      await navigator.clipboard.writeText(status.token);
      toast(t('localApiTokenCopied'), 'info');
    } catch {
      toast(status.token, 'info');
    }
  };

  const regenerate = async () => {
    if (!window.electronAPI || busy) return;
    setBusy(true);
    try {
      setStatus(await window.electronAPI.localApiRegenerateToken());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="local-api-panel">
      <div className="section-head">
        <div>
          <div className="section-title">{t('localApiTitle')}</div>
          <div className="section-subtitle">{t('localApiDesc')}</div>
        </div>
        <div className="section-actions">
          <button
            type="button"
            className={`btn btn-sm ${status?.enabled ? 'btn-secondary' : 'btn-primary'}`}
            disabled={busy || !status?.encryptionAvailable}
            onClick={() => void toggle(!status?.enabled)}
          >{t(status?.enabled ? 'localApiDisable' : 'localApiEnable')}</button>
        </div>
      </div>

      {status?.error && <div className="plugin-item-error">{t('localApiError', { error: status.error })}</div>}

      <div className="local-api-rows">
        <div className="local-api-row">
          <span className="field-label">{t('localApiEndpoint')}</span>
          <code>{status?.url || '127.0.0.1（未监听）'}</code>
        </div>
        <div className="local-api-row">
          <span className="field-label">{t('localApiToken')}</span>
          <div className="local-api-token-actions">
            <code>{status?.enabled && status.token ? '••••••••（已加密存储）' : t('localApiTokenHidden')}</code>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!status?.token} onClick={() => void copyToken()}>
              <Copy /> {t('localApiCopyToken')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !status?.encryptionAvailable} onClick={() => void regenerate()}>
              <Refresh /> {t('localApiRegenerate')}
            </button>
          </div>
        </div>
      </div>
      <div className="onboarding-hint"><Shield /> {t('localApiRestartNote')}</div>
    </div>
  );
};

export default LocalApiPanel;
