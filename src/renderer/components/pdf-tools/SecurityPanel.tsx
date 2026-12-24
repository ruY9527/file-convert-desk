import React from 'react';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** PDF 加密与解密（密码严格不落日志/历史） */
const SecurityPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, securityFile, setSecurityFile, encryptPassword, setEncryptPassword,
    decryptPassword, setDecryptPassword, handleEncrypt, handleDecrypt } = ctx;
  return (
    <ToolPanelShell
      title={t('pdfSecurityTab')}
      desc={t('toolDescSecurity')}
      status={t('pdfPasswordPrivacyHint')}
    >
      <FilePickerRow
        t={t}
        file={securityFile}
        onPick={async () => setSecurityFile((await pickPdfs(false))[0] || '')}
        onClear={() => setSecurityFile('')}
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
        <div className="tool-picker-card" style={{ justifyContent: 'space-between' }}>
          <div className="settings-title" style={{ marginBottom: '8px' }}>{t('pdfEncryptTitle')}</div>
          <input className="input" type="password" value={encryptPassword} onChange={e => setEncryptPassword(e.target.value)}
            placeholder={t('pdfEncryptPassword')} />
          <div className="tool-picker-actions" style={{ justifyContent: 'flex-end', marginTop: '12px' }}>
            <button type="button" className="btn btn-primary" disabled={busy || !securityFile || !encryptPassword.trim()} onClick={() => void handleEncrypt()}>
              {t('pdfEncryptRun')}
            </button>
          </div>
        </div>
        <div className="tool-picker-card" style={{ justifyContent: 'space-between' }}>
          <div className="settings-title" style={{ marginBottom: '8px' }}>{t('pdfDecryptTitle')}</div>
          <input className="input" type="password" value={decryptPassword} onChange={e => setDecryptPassword(e.target.value)}
            placeholder={t('pdfDecryptPassword')} />
          <div className="tool-picker-actions" style={{ justifyContent: 'flex-end', marginTop: '12px' }}>
            <button type="button" className="btn btn-secondary" disabled={busy || !securityFile || !decryptPassword.trim()} onClick={() => void handleDecrypt()}>
              {t('pdfDecryptRun')}
            </button>
          </div>
        </div>
      </div>
    </ToolPanelShell>
  );
};

export default SecurityPanel;
