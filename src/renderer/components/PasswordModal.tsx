import React, { useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';

interface PasswordModalProps {
  fileName: string;
  error?: string;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

/** 加密 PDF 密码输入。密码只存在于本次组件状态，不写入设置、历史或任何本地文件。 */
const PasswordModal: React.FC<PasswordModalProps> = ({ fileName, error, onSubmit, onCancel }) => {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useModalA11y(dialogRef, onCancel);

  const submit = () => {
    if (password.trim()) onSubmit(password);
  };

  return (
    <div
      role="presentation"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
      }}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={t('passwordTitle')} tabIndex={-1}
        className="card" style={{ width: '420px', maxWidth: '90vw', margin: 0 }}>
        <h3 style={{ marginBottom: '12px' }}>{t('passwordTitle')}</h3>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px', wordBreak: 'break-all' }}>
          {fileName}
        </p>
        {error && (
          <div style={{
            background: 'var(--color-error-bg)', border: '1px solid var(--color-error-border)', borderRadius: '6px',
            padding: '8px 12px', fontSize: '13px', color: 'var(--color-error)', marginBottom: '12px'
          }}>
            <span aria-live="assertive">{error}</span>
          </div>
        )}
        <input
          ref={inputRef}
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
          aria-label={t('passwordPlaceholder')}
          placeholder={t('passwordPlaceholder')}
          style={{
            width: '100%', padding: '10px 12px', borderRadius: '6px',
            border: '1px solid var(--border-default)', fontSize: '14px', marginBottom: '16px'
          }}
        />
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
          <button className="btn btn-secondary" onClick={onCancel}>{t('passwordCancel')}</button>
          <button className="btn btn-primary" onClick={submit} disabled={!password.trim()}>{t('passwordSubmit')}</button>
        </div>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '12px' }}>
          {t('cancelPassword')}
        </p>
      </div>
    </div>
  );
};

export default PasswordModal;
