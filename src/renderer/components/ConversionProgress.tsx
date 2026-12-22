import React from 'react';
import { ConversionProgress as Progress } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n';

interface ConversionProgressProps {
  progress: Progress;
}

const statusKeys: Record<string, TranslationKey> = {
  reading: 'statusPending',
  converting: 'statusConverting',
  writing: 'statusConverting',
  completed: 'successDone',
  error: 'statusError'
};

const ConversionProgress: React.FC<ConversionProgressProps> = ({ progress }) => {
  const { t } = useTranslation();
  return (
    <div className="card">
      <h3 style={{ marginBottom: '20px' }}>{t('statusConverting')}</h3>

      <div className="progress-container" role="status" aria-live="polite">
        <div className="progress-bar">
          <div
            className="progress-fill"
            style={{ width: `${progress.progress}%` }}
          />
        </div>
        <div className="progress-text">
          {progress.message || (statusKeys[progress.status] ? t(statusKeys[progress.status]) : t('statusConverting'))}
        </div>
      </div>

      <div style={{
        marginTop: '20px',
        textAlign: 'center',
        color: 'var(--text-secondary)'
      }}>
        <div style={{
          display: 'inline-block',
          padding: '8px 16px',
          background: 'var(--bg-canvas)',
          borderRadius: '20px',
          fontSize: '14px'
        }}>
          {progress.progress}%
        </div>
      </div>
    </div>
  );
};

export default ConversionProgress;
