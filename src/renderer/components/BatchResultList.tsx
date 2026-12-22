import React, { useState } from 'react';
import { FileFormat } from '../../types';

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
}

interface BatchResultListProps {
  results: BatchResultItem[];
  isElectron?: boolean;
  onOpenFolder?: (outputPath: string) => void;
  onOpenFile?: (outputPath: string) => void;
  onPreview?: (outputPath: string) => void;
  onRetryFailed?: () => void;
  onReset: () => void;
  /** 转换进行中：隐藏完成态操作按钮 */
  inProgress?: boolean;
}

const STATUS_ICON: Record<QueueStatus, string> = {
  pending: '⏳',
  converting: '🔄',
  success: '✅',
  error: '❌',
  cancelled: '⏹️'
};

const STATUS_TEXT: Record<QueueStatus, string> = {
  pending: '等待中',
  converting: '转换中',
  success: '成功',
  error: '失败',
  cancelled: '已取消'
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
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  const successCount = results.filter(item => statusOf(item) === 'success').length;
  const failCount = results.filter(item => statusOf(item) === 'error').length;
  const cancelledCount = results.filter(item => statusOf(item) === 'cancelled').length;

  const rowBackground = (status: QueueStatus): string => {
    switch (status) {
      case 'success': return '#fafafa';
      case 'error': return '#fffbe6';
      case 'cancelled': return '#f5f5f5';
      default: return '#fff';
    }
  };

  return (
    <div className="result-card">
      <div className="result-icon">{failCount === 0 ? '✅' : '⚠️'}</div>
      <div className="result-text">
        {inProgress ? '正在转换' : (cancelledCount > 0 ? '批量转换已停止' : '批量转换完成')}
      </div>

      <div style={{
        display: 'flex',
        gap: '12px',
        justifyContent: 'center',
        marginBottom: '16px',
        flexWrap: 'wrap'
      }}>
        {successCount > 0 && (
          <span style={{ background: '#f6ffed', border: '1px solid #b7eb8f', borderRadius: '16px', padding: '4px 12px', fontSize: '13px', color: '#52c41a' }}>
            {successCount} 个成功
          </span>
        )}
        {failCount > 0 && (
          <span style={{ background: '#fff2f0', border: '1px solid #ffccc7', borderRadius: '16px', padding: '4px 12px', fontSize: '13px', color: '#ff4d4f' }}>
            {failCount} 个失败
          </span>
        )}
        {cancelledCount > 0 && (
          <span style={{ background: '#f5f5f5', border: '1px solid #d9d9d9', borderRadius: '16px', padding: '4px 12px', fontSize: '13px', color: '#999' }}>
            {cancelledCount} 个已取消
          </span>
        )}
      </div>

      <div style={{
        border: '1px solid #e8e8e8',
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
                  borderBottom: index < results.length - 1 ? '1px solid #f0f0f0' : 'none',
                  background: rowBackground(status),
                  cursor: status === 'error' ? 'pointer' : 'default'
                }}
                onClick={() => {
                  if (status === 'error') setExpandedIndex(expandedIndex === index ? null : index);
                }}
              >
                <span style={{ marginRight: '4px', fontSize: '14px' }}>{STATUS_ICON[status]}</span>
                <span style={{
                  flex: 1,
                  minWidth: 120,
                  fontSize: '13px',
                  color: '#333',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}>
                  {item.fileName}
                </span>
                <span style={{ fontSize: '12px', color: status === 'error' ? '#ff4d4f' : '#999' }}>
                  {STATUS_TEXT[status]}
                </span>

                {status === 'success' && isElectron && item.outputPath && (
                  <>
                    {onPreview && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={(event) => { event.stopPropagation(); onPreview(item.outputPath!); }}
                      >
                        预览
                      </button>
                    )}
                    {onOpenFile && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={(event) => { event.stopPropagation(); onOpenFile(item.outputPath!); }}
                      >
                        打开文件
                      </button>
                    )}
                    {onOpenFolder && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={(event) => { event.stopPropagation(); onOpenFolder(item.outputPath!); }}
                      >
                        打开所在文件夹
                      </button>
                    )}
                  </>
                )}

                {status === 'error' && (
                  <span style={{ fontSize: '12px', color: '#999' }}>
                    {expandedIndex === index ? '收起' : '详情'}
                  </span>
                )}
              </div>

              {status === 'error' && expandedIndex === index && item.error && (
                <div style={{
                  padding: '10px 14px',
                  background: '#fff2f0',
                  borderBottom: index < results.length - 1 ? '1px solid #f0f0f0' : 'none',
                  fontSize: '12px',
                  color: '#cf1322',
                  lineHeight: '1.6',
                  wordBreak: 'break-all'
                }}>
                  {item.error}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!inProgress && (
        <div className="result-actions">
          {failCount > 0 && onRetryFailed && (
            <button className="btn btn-primary" onClick={onRetryFailed}>重试失败项</button>
          )}
          <button className="btn btn-secondary" onClick={onReset}>继续转换</button>
        </div>
      )}
    </div>
  );
};

export default BatchResultList;
