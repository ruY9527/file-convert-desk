import React, { useState } from 'react';

interface ConversionResultProps {
  success: boolean;
  outputPath?: string;
  isElectron?: boolean;
  error?: string;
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
  onOpenFile,
  onOpenFolder,
  onPreview,
  onReset
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopyPath = async () => {
    if (outputPath) {
      try {
        await navigator.clipboard.writeText(outputPath);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        // 降级方案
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
      <div className="result-card">
        <div className="result-icon">✅</div>
        <div className="result-text">
          转换完成！
        </div>
        <div style={{
          marginBottom: '16px',
          background: '#e6f7ff',
          border: '1px solid #91d5ff',
          borderRadius: '8px',
          padding: '12px 16px',
          fontSize: '14px',
          color: '#1890ff'
        }}>
          {isElectron ? '文件已保存到下方所示位置' : '文件已由浏览器下载，请在下载记录中查看'}
        </div>
        {outputPath && (
          <div style={{
            marginBottom: '20px',
            background: '#f6ffed',
            border: '1px solid #b7eb8f',
            borderRadius: '8px',
            padding: '16px',
            textAlign: 'left'
          }}>
            <div style={{
              fontSize: '12px',
              color: '#666',
              marginBottom: '8px',
              fontWeight: 500
            }}>
              保存位置：
            </div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <code style={{
                flex: 1,
                background: '#fff',
                padding: '8px 12px',
                borderRadius: '4px',
                fontSize: '13px',
                color: '#333',
                border: '1px solid #e8e8e8',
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
                {copied ? '已复制 ✓' : '复制路径'}
              </button>
            </div>
          </div>
        )}
        <div className="result-actions">
          {onPreview && isElectron && (
            <button className="btn btn-secondary" onClick={onPreview}>
              预览结果
            </button>
          )}
          {onOpenFile && (
            <button className="btn btn-primary" onClick={onOpenFile}>
              打开文件
            </button>
          )}
          {onOpenFolder && (
            <button className="btn btn-secondary" onClick={onOpenFolder}>
              打开所在文件夹
            </button>
          )}
          <button className="btn btn-secondary" onClick={onReset}>
            继续转换
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="error-card">
      <div className="error-icon">❌</div>
      <div className="error-text">
        {error || '转换过程中出现问题'}
      </div>
      <div style={{ marginTop: '16px' }}>
        <button className="btn btn-primary" onClick={onReset}>
          重新尝试
        </button>
      </div>
    </div>
  );
};

export default ConversionResult;
