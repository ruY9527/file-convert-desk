import React from 'react';
import { ConversionProgress as Progress } from '../../types';

interface ConversionProgressProps {
  progress: Progress;
}

const statusMessages: Record<string, string> = {
  reading: '正在读取文件...',
  converting: '正在转换...',
  writing: '正在保存文件...',
  completed: '转换完成',
  error: '转换失败'
};

const ConversionProgress: React.FC<ConversionProgressProps> = ({ progress }) => {
  return (
    <div className="card">
      <h3 style={{ marginBottom: '20px' }}>正在转换</h3>

      <div className="progress-container">
        <div className="progress-bar">
          <div
            className="progress-fill"
            style={{ width: `${progress.progress}%` }}
          />
        </div>
        <div className="progress-text">
          {progress.message || statusMessages[progress.status] || '处理中...'}
        </div>
      </div>

      <div style={{
        marginTop: '20px',
        textAlign: 'center',
        color: '#666'
      }}>
        <div style={{
          display: 'inline-block',
          padding: '8px 16px',
          background: '#f5f5f5',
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
