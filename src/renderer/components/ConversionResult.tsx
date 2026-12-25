import React, { useState } from 'react';
import { ConversionReport } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import ConversionReportView from './ConversionReportView';
import { Check, X } from './Icons';
import SendToMenu from './SendToMenu';

interface ConversionResultProps {
  success: boolean;
  outputPath?: string;
  isElectron?: boolean;
  error?: string;
  report?: ConversionReport;
  duration?: number;
  onOpenFile?: () => void;
  onOpenFolder?: () => void;
  onPreview?: () => void;
  onReset: () => void;
}

const ConversionResult: React.FC<ConversionResultProps> = ({
  success,
  outputPath,
  isElectron,
  error,
  report,
  duration,
  onOpenFile,
  onOpenFolder,
  onPreview,
  onReset
}) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const handleCopyPath = async () => {
    if (outputPath) {
      try {
        await navigator.clipboard.writeText(outputPath);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        const textArea = document.createElement('textarea');
        textArea.value = outputPath;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    }
  };

  if (success) {
    return (
      <div className="result-card" role="status" aria-live="polite">
        <div className="result-icon" style={{ color: 'var(--color-success)' }}><Check size={32} /></div>
        <div className="result-text">
          {t('successDone')}
        </div>
        <div style={{
          marginBottom: '16px',
          background: 'var(--color-primary-bg)',
          border: '1px solid var(--color-primary)',
          borderRadius: '8px',
          padding: '12px 16px',
          fontSize: '14px',
          color: 'var(--color-primary)'
        }}>
          {isElectron ? t('successSaved') : t('browserDownloadHint')}
        </div>
        {outputPath && (
          <div style={{
            marginBottom: '20px',
            background: 'var(--color-success-bg)',
            border: '1px solid var(--color-success-border)',
            borderRadius: '8px',
            padding: '16px',
            textAlign: 'left'
          }}>
            <div style={{
              fontSize: '12px',
              color: 'var(--text-secondary)',
              marginBottom: '8px',
              fontWeight: 500
            }}>
              {t('saveLocation')}：
            </div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <code style={{
                flex: 1,
                background: 'var(--bg-surface)',
                padding: '8px 12px',
                borderRadius: '4px',
                fontSize: '13px',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-default)',
                wordBreak: 'break-all',
                fontFamily: 'Menlo, Monaco, "Courier New", monospace'
              }}>
                {outputPath}
              </code>
              <button
                className="btn btn-secondary btn-sm"
                onClick={handleCopyPath}
                style={{ whiteSpace: 'nowrap' }}
              >
                {copied ? t('copied') : t('copyPath')}
              </button>
            </div>
          </div>
        )}
        {report && <ConversionReportView report={report} duration={duration} />}
        <div className="result-actions">
          {onPreview && isElectron && (
            <button className="btn btn-secondary" onClick={onPreview}>
              {t('preview')}
            </button>
          )}
          {onOpenFile && (
            <button className="btn btn-primary" onClick={onOpenFile}>
              {t('openFile')}
            </button>
          )}
          {onOpenFolder && (
            <button className="btn btn-secondary" onClick={onOpenFolder}>
              {t('openFolder')}
            </button>
          )}
          {isElectron && outputPath && <SendToMenu filePath={outputPath} />}
          <button className="btn btn-secondary" onClick={onReset}>
            {t('continueConvert')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="error-card" role="alert" aria-live="assertive">
      <div className="error-icon" style={{ color: 'var(--color-error)' }}><X size={32} /></div>
      <div className="error-text">
        {error || t('errGeneric')}
      </div>
      <div style={{ marginTop: '16px' }}>
        <button className="btn btn-primary" onClick={onReset}>
          {t('returnRetry')}
        </button>
      </div>
    </div>
  );
};

export default ConversionResult;
