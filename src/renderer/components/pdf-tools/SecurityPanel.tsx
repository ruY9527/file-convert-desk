import React from 'react';
import FilePickerRow from './FilePickerRow';
import { PdfToolContext } from './types';

/** PDF 加密与解密（密码严格不落日志/历史） */
const SecurityPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, securityFile, setSecurityFile, encryptPassword, setEncryptPassword,
    decryptPassword, setDecryptPassword, handleEncrypt, handleDecrypt } = ctx;
  return (
    <div>
      <FilePickerRow t={t} file={securityFile} onPick={async () => setSecurityFile((await pickPdfs(false))[0] || '')} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
        <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px' }}>
          <div className="settings-title">{t('pdfEncryptTitle')}</div>
          <input className="input" type="password" value={encryptPassword} onChange={e => setEncryptPassword(e.target.value)}
            placeholder={t('pdfEncryptPassword')}
            style={{ marginBottom: '8px' }} />
          <button type="button" className="btn btn-primary" disabled={busy || !securityFile || !encryptPassword.trim()} onClick={() => void handleEncrypt()}>
            {t('pdfEncryptRun')}
          </button>
        </div>
        <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px' }}>
          <div className="settings-title">{t('pdfDecryptTitle')}</div>
          <input className="input" type="password" value={decryptPassword} onChange={e => setDecryptPassword(e.target.value)}
            placeholder={t('pdfDecryptPassword')}
            style={{ marginBottom: '8px' }} />
          <button type="button" className="btn btn-primary" disabled={busy || !securityFile || !decryptPassword.trim()} onClick={() => void handleDecrypt()}>
            {t('pdfDecryptRun')}
          </button>
        </div>
      </div>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '10px' }}>{t('pdfPasswordPrivacyHint')}</div>
    </div>
  );
};

export default SecurityPanel;
