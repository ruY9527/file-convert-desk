import React from 'react';
import { FileFormat, ConversionOptions } from '../../types';

interface ConversionSettingsProps {
  targetFormat: FileFormat;
  options: ConversionOptions;
  onFormatChange: (format: FileFormat) => void;
  onOptionsChange: (options: Partial<ConversionOptions>) => void;
}

const formatOptions = [
  { value: 'docx', label: 'Word 文档', icon: '📝', recommended: true },
  { value: 'pdf', label: 'PDF 文件', icon: '📄' },
  { value: 'md', label: 'Markdown', icon: '📋' },
  { value: 'html', label: '网页', icon: '🌐' },
  { value: 'txt', label: '纯文本', icon: '📃' }
];

const ConversionSettings: React.FC<ConversionSettingsProps> = ({
  targetFormat,
  options,
  onFormatChange,
  onOptionsChange
}) => {
  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>转换设置</h3>

      <div className="settings-section">
        <div className="settings-title">转换成</div>
        <div className="settings-group">
          {formatOptions.map(format => (
            <button
              key={format.value}
              className={`settings-option ${targetFormat === format.value ? 'selected' : ''}`}
              onClick={() => onFormatChange(format.value as FileFormat)}
            >
              <span>{format.icon} </span>
              <span>{format.label}</span>
              {format.recommended && (
                <span style={{
                  marginLeft: '4px',
                  fontSize: '12px',
                  background: '#52c41a',
                  color: 'white',
                  padding: '2px 6px',
                  borderRadius: '4px'
                }}>
                  推荐
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {targetFormat === 'pdf' && (
        <>
          <div className="settings-section">
            <div className="settings-title">页面大小</div>
            <div className="settings-group">
              <button
                className={`settings-option ${options.pageSize === 'A4' ? 'selected' : ''}`}
                onClick={() => onOptionsChange({ pageSize: 'A4' })}
              >
                A4
              </button>
              <button
                className={`settings-option ${options.pageSize === 'Letter' ? 'selected' : ''}`}
                onClick={() => onOptionsChange({ pageSize: 'Letter' })}
              >
                Letter
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-title">页边距</div>
            <div className="settings-group">
              <button
                className={`settings-option ${options.margins === 'narrow' ? 'selected' : ''}`}
                onClick={() => onOptionsChange({ margins: 'narrow' })}
              >
                窄
              </button>
              <button
                className={`settings-option ${options.margins === 'normal' ? 'selected' : ''}`}
                onClick={() => onOptionsChange({ margins: 'normal' })}
              >
                普通
              </button>
              <button
                className={`settings-option ${options.margins === 'wide' ? 'selected' : ''}`}
                onClick={() => onOptionsChange({ margins: 'wide' })}
              >
                宽
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default ConversionSettings;
