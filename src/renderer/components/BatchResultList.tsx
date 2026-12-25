import React, { useState } from 'react';
import { ConversionReport, FileFormat } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n';
import ConversionReportView from './ConversionReportView';
import SendToMenu from './SendToMenu';
import { Alert, Check, Clock, Refresh, X } from './Icons';
import type { IconProps } from './Icons';

export type QueueStatus = 'pending' | 'converting' | 'success' | 'error' | 'cancelled';

export interface BatchResultItem {
  id?: string;
  fileName: string;
  success: boolean;
  outputPath?: string;
  error?: string;
  status?: QueueStatus;
  sourcePath?: string;
  targetFormat?: FileFormat;
  duration?: number;
  report?: ConversionReport;
}

interface BatchResultListProps {
  results: BatchResultItem[];
  isElectron?: boolean;
  onOpenFolder?: (outputPath: string) => void;
  onOpenFile?: (outputPath: string) => void;
  onPreview?: (outputPath: string, sourcePath?: string) => void;
  onRetryFailed?: () => void;
  onReset: () => void;
  /** 转换进行中：隐藏完成态操作按钮 */
  inProgress?: boolean;
}

const STATUS_ICON: Record<QueueStatus, React.FC<IconProps>> = {
  pending: Clock,
  converting: Refresh,
  success: Check,
  error: X,
  cancelled: X
};

const STATUS_COLOR: Record<QueueStatus, string> = {
  pending: 'var(--text-muted)',
  converting: 'var(--color-primary)',
  success: 'var(--color-success)',
  error: 'var(--color-error)',
  cancelled: 'var(--text-muted)'
};

const STATUS_KEY: Record<QueueStatus, TranslationKey> = {
  pending: 'statusPending',
  converting: 'statusConverting',
  success: 'statusSuccess',
  error: 'statusError',
  cancelled: 'statusCancelled'
};

const statusOf = (item: BatchResultItem): QueueStatus => item.status || (item.success ? 'success' : 'error');

const BatchResultList: React.FC<BatchResultListProps> = ({
  results,
  isElectron,
  onOpenFolder,
  onOpenFile,
  onPreview,
  onRetryFailed,
  onReset,
  inProgress = false
}) => {
  const { t } = useTranslation();
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  const successCount = results.filter(item => statusOf(item) === 'success').length;
  const failCount = results.filter(item => statusOf(item) === 'error').length;
  const cancelledCount = results.filter(item => statusOf(item) === 'cancelled').length;

  const rowBackground = (status: QueueStatus): string => {
    switch (status) {
      case 'success': return 'var(--bg-muted)';
      case 'error': return 'var(--color-warning-bg)';
      case 'cancelled': return 'var(--bg-canvas)';
      default: return 'var(--bg-surface)';
    }
  };

  return (
    <div className="result-card">
      <div className="result-icon" style={{ color: failCount === 0 ? 'var(--color-success)' : 'var(--color-warning)' }}>
        {failCount === 0 ? <Check size={32} /> : <Alert size={32} />}
      </div>
      <div className="result-text">
        {inProgress ? t('statusConverting') : (cancelledCount > 0 ? t('batchStopped') : t('batchDone'))}
      </div>

      <div style={{
        display: 'flex',
        gap: '12px',
        justifyContent: 'center',
        marginBottom: '16px',
        flexWrap: 'wrap'
      }}>
        {successCount > 0 && (
          <span aria-live="polite" style={{ background: 'var(--color-success-bg)', border: '1px solid var(--color-success-border)', borderRadius: '16px', padding: '4px 12px', fontSize: '13px', color: 'var(--color-success)' }}>
            {successCount} {t('statusSuccess')}
          </span>
        )}
        {failCount > 0 && (
          <span aria-live="polite" style={{ background: 'var(--color-error-bg)', border: '1px solid var(--color-error-border)', borderRadius: '16px', padding: '4px 12px', fontSize: '13px', color: 'var(--color-error)' }}>
            {failCount} {t('statusError')}
          </span>
        )}
        {cancelledCount > 0 && (
          <span aria-live="polite" style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)', borderRadius: '16px', padding: '4px 12px', fontSize: '13px', color: 'var(--text-muted)' }}>
            {cancelledCount} {t('statusCancelled')}
          </span>
        )}
      </div>

      <div style={{
        border: '1px solid var(--border-default)',
        borderRadius: '8px',
        overflow: 'hidden',
        marginBottom: '20px',
        textAlign: 'left'
      }}>
        {results.map((item, index) => {
          const status = statusOf(item);
          return (
            <div key={item.id || `${item.fileName}-${index}`}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '6px',
                  padding: '10px 14px',
                  borderBottom: index < results.length - 1 ? '1px solid var(--border-subtle)' : 'none',
                  background: rowBackground(status),
                  cursor: status === 'error' ? 'pointer' : 'default'
                }}
                onClick={() => {
                  if (status === 'error') setExpandedIndex(expandedIndex === index ? null : index);
                }}
              >
                <span style={{ display: 'inline-flex', color: STATUS_COLOR[status] }}>{React.createElement(STATUS_ICON[status], { size: 15 })}</span>
                <span style={{
                  flex: 1,
                  minWidth: 120,
                  fontSize: '13px',
                  color: 'var(--text-primary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}>
                  {item.fileName}
                </span>
                <span style={{ fontSize: '12px', color: status === 'error' ? 'var(--color-error)' : 'var(--text-muted)' }}>
                  {t(STATUS_KEY[status])}
                </span>

                {status === 'success' && isElectron && item.outputPath && (
                  <>
                    {onPreview && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={(event) => { event.stopPropagation(); onPreview(item.outputPath!, item.sourcePath); }}
                      >
                        {t('preview')}
                      </button>
                    )}
                    {onOpenFile && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={(event) => { event.stopPropagation(); onOpenFile(item.outputPath!); }}
                      >
                        {t('openFile')}
                      </button>
                    )}
                    {onOpenFolder && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={(event) => { event.stopPropagation(); onOpenFolder(item.outputPath!); }}
                      >
                        {t('openFolder')}
                      </button>
                    )}
                    <SendToMenu filePath={item.outputPath} size="sm" />
                  </>
                )}

                {status === 'error' && (
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {expandedIndex === index ? '−' : '+'}
                  </span>
                )}
              </div>

              {status === 'error' && expandedIndex === index && item.error && (
                <div style={{
                  padding: '10px 14px',
                  background: 'var(--color-error-bg)',
                  borderBottom: index < results.length - 1 ? '1px solid var(--border-subtle)' : 'none',
                  fontSize: '12px',
                  color: 'var(--color-error)',
                  lineHeight: '1.6',
                  wordBreak: 'break-all'
                }}>
                  {item.error}
                </div>
              )}
              {status === 'success' && item.report && (
                <div style={{ padding: '0 14px 8px' }}>
                  <ConversionReportView report={item.report} duration={item.duration} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!inProgress && (
        <div className="result-actions">
          {failCount > 0 && onRetryFailed && (
            <button className="btn btn-primary" onClick={onRetryFailed}>{t('retryFailed')}</button>
          )}
          <button className="btn btn-secondary" onClick={onReset}>{t('continueConvert')}</button>
        </div>
      )}
    </div>
  );
};

export default BatchResultList;
