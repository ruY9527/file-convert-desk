import React from 'react';
import FilePickerRow from './FilePickerRow';
import BatchModeBar from './BatchModeBar';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** PDF 加密与解密（密码严格不落日志/历史/Recipe；v3.4 加密支持批量） */
const SecurityPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, securityFile, setSecurityFile, encryptPassword, setEncryptPassword,
    decryptPassword, setDecryptPassword, handleEncrypt, handleDecrypt,
    batchMode, setBatchMode, batchFiles, setBatchFiles, batchOutputDir, pickBatchOutputDir,
    runBatchTool, batchSummary } = ctx;
  const isBatch = batchMode.encrypt;
  const files = batchFiles.encrypt;
  return (
    <ToolPanelShell
      title={t('pdfSecurityTab')}
      desc={t('toolDescSecurity')}
      status={t('pdfPasswordPrivacyHint')}
    >
      <BatchModeBar
        t={t} tool="encrypt" enabled={isBatch} onToggle={on => setBatchMode('encrypt', on)}
        files={files}
        onPickFiles={async () => {
          const picked = await pickPdfs(true);
          if (picked.length > 0) setBatchFiles('encrypt', [...files, ...picked]);
        }}
        onRemoveFile={index => setBatchFiles('encrypt', files.filter((_, i) => i !== index))}
        outputDir={batchOutputDir} onPickOutputDir={pickBatchOutputDir} summary={batchSummary}
      />
      {!isBatch && (
        <FilePickerRow
          t={t}
          file={securityFile}
          onPick={async () => setSecurityFile((await pickPdfs(false))[0] || '')}
          onClear={() => setSecurityFile('')}
        />
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
        <div className="tool-picker-card" style={{ justifyContent: 'space-between' }}>
          <div className="settings-title" style={{ marginBottom: '8px' }}>{t('pdfEncryptTitle')}</div>
          <input className="input" type="password" value={encryptPassword} onChange={e => setEncryptPassword(e.target.value)}
            placeholder={t('pdfEncryptPassword')} />
          <div className="tool-picker-actions" style={{ justifyContent: 'flex-end', marginTop: '12px' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !encryptPassword.trim() || (isBatch ? files.length === 0 || !batchOutputDir : !securityFile)}
              onClick={() => void (isBatch
                ? runBatchTool('encrypt', { password: encryptPassword })
                : handleEncrypt())}
            >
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
