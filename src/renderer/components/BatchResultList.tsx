import React, { useState } from 'react';

export interface BatchResultItem {
  id?: string;
  fileName: string;
  success: boolean;
  outputPath?: string;
  error?: string;
}

interface BatchResultListProps {
  results: BatchResultItem[];
  isElectron?: boolean;
  onOpenFolder?: (outputPath: string) => void;
  onReset: () => void;
}

const BatchResultList: React.FC<BatchResultListProps> = ({ results, isElectron, onOpenFolder, onReset }) => {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  const successCount = results.filter(r => r.success).length;
  const failCount = results.filter(r => !r.success).length;

  return (
    <div className="result-card">
      <div className="result-icon">{failCount === 0 ? '✅' : '⚠️'}</div>
      <div className="result-text">
        批量转换完成
      </div>

      <div style={{
        display: 'flex',
        gap: '12px',
        justifyContent: 'center',
        marginBottom: '16px'
      }}>
        {successCount > 0 && (
          <span style={{
            background: '#f6ffed',
            border: '1px solid #b7eb8f',
            borderRadius: '16px',
            padding: '4px 12px',
            fontSize: '13px',
            color: '#52c41a'
          }}>
            {successCount} 个成功
          </span>
        )}
        {failCount > 0 && (
          <span style={{
            background: '#fff2f0',
            border: '1px solid #ffccc7',
            borderRadius: '16px',
            padding: '4px 12px',
            fontSize: '13px',
            color: '#ff4d4f'
          }}>
            {failCount} 个失败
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
        {results.map((item, index) => (
          <div key={item.id || `${item.fileName}-${index}`}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '10px 14px',
                borderBottom: index < results.length - 1 ? '1px solid #f0f0f0' : 'none',
                background: item.success ? '#fafafa' : '#fffbe6',
                cursor: item.success ? 'default' : 'pointer',
              }}
              onClick={() => {
                if (!item.success) {
                  setExpandedIndex(expandedIndex === index ? null : index);
                }
              }}
            >
              <span style={{ marginRight: '8px', fontSize: '14px' }}>
                {item.success ? '✅' : '❌'}
              </span>
              <span style={{
                flex: 1,
                fontSize: '13px',
                color: '#333',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}>
                {item.fileName}
              </span>
              {item.success && isElectron && item.outputPath && onOpenFolder && (
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ marginLeft: '8px', whiteSpace: 'nowrap' }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenFolder(item.outputPath!);
                  }}
                >
                  打开所在文件夹
                </button>
              )}
              {!item.success && (
                <span style={{
                  fontSize: '12px',
                  color: '#999',
                  marginLeft: '8px'
                }}>
                  {expandedIndex === index ? '收起' : '详情'}
                </span>
              )}
            </div>

            {!item.success && expandedIndex === index && item.error && (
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
        ))}
      </div>

      <div className="result-actions">
        <button className="btn btn-primary" onClick={onReset}>
          继续转换
        </button>
      </div>
    </div>
  );
};

export default BatchResultList;
