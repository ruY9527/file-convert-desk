import React from 'react';
import { AppSettings, SystemPaths } from '../../types';

interface ConversionSettingsProps {
  settings: AppSettings;
  systemPaths: SystemPaths;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
}

const OUTPUT_MODES: { value: AppSettings['outputMode']; label: string }[] = [
  { value: 'same-dir', label: '与原文件放在一起' },
  { value: 'downloads', label: '下载文件夹' },
  { value: 'desktop', label: '桌面' },
  { value: 'custom', label: '自定义文件夹' }
];

const CONFLICT_STRATEGIES: { value: AppSettings['conflictStrategy']; label: string }[] = [
  { value: 'auto-number', label: '自动换个名字（推荐）' },
  { value: 'suffix-converted', label: '在名字后加上 _converted' },
  { value: 'overwrite-confirm', label: '覆盖前先问我' }
];

const PAGE_SIZES: { value: AppSettings['pageSize']; label: string }[] = [
  { value: 'A4', label: 'A4' },
  { value: 'Letter', label: 'Letter' }
];

const MARGINS: { value: AppSettings['margins']; label: string }[] = [
  { value: 'narrow', label: '窄' },
  { value: 'normal', label: '标准' },
  { value: 'wide', label: '宽' }
];

const THEMES: { value: AppSettings['pdfTheme']; label: string }[] = [
  { value: 'clean', label: '简洁文档' },
  { value: 'academic', label: '学术论文' },
  { value: 'dark-code', label: '深色代码' }
];

const optionButton = (active: boolean): React.CSSProperties => ({
  padding: '8px 14px',
  border: '1px solid ' + (active ? 'var(--primary-color)' : 'var(--border-color)'),
  borderRadius: '6px',
  background: active ? 'var(--primary-color)' : '#fff',
  color: active ? '#fff' : 'var(--text-color)',
  cursor: 'pointer',
  fontSize: '13px'
});

const hintStyle: React.CSSProperties = {
  fontSize: '12px',
  color: '#999',
  marginTop: '8px',
  wordBreak: 'break-all'
};

const ConversionSettings: React.FC<ConversionSettingsProps> = ({
  settings,
  systemPaths,
  onSettingsChange
}) => {
  const isElectron = !!window.electronAPI;

  const outputHint = (() => {
    if (!isElectron) return '在浏览器中文件会下载到浏览器默认下载位置，这里的设置仅作记录。';
    switch (settings.outputMode) {
      case 'same-dir': return '转换后的文件会和原文件放在同一个文件夹。';
      case 'desktop': return systemPaths.desktop ? `保存到：${systemPaths.desktop}` : '正在获取桌面位置…';
      case 'custom': return settings.customOutputDir ? `保存到：${settings.customOutputDir}` : '请选择您想保存到的文件夹。';
      default: return systemPaths.downloads ? `保存到：${systemPaths.downloads}` : '正在获取下载文件夹位置…';
    }
  })();

  const chooseCustomDir = async () => {
    if (!window.electronAPI) {
      alert('浏览器端无法选择文件夹，文件会下载到浏览器默认下载位置。');
      return;
    }
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) onSettingsChange({ customOutputDir: dir, outputMode: 'custom' });
  };

  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>转换设置</h3>

      <div className="settings-section">
        <div className="settings-title">保存到哪里</div>
        <div className="settings-group">
          {OUTPUT_MODES.map(mode => (
            <button
              key={mode.value}
              type="button"
              style={optionButton(settings.outputMode === mode.value)}
              onClick={() => onSettingsChange({ outputMode: mode.value })}
            >
              {mode.label}
            </button>
          ))}
        </div>
        {settings.outputMode === 'custom' && (
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <input
              type="text"
              value={settings.customOutputDir}
              onChange={(e) => onSettingsChange({ customOutputDir: e.target.value })}
              placeholder="点击右侧按钮选择文件夹"
              style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid #d9d9d9', fontSize: '13px', minWidth: 0 }}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={chooseCustomDir}>
              选择文件夹
            </button>
          </div>
        )}
        <div style={hintStyle}>{outputHint}</div>
      </div>

      <div className="settings-section">
        <div className="settings-title">如果文件名已经存在</div>
        <select
          className="format-select"
          value={settings.conflictStrategy}
          onChange={(e) => onSettingsChange({ conflictStrategy: e.target.value as AppSettings['conflictStrategy'] })}
          style={{ width: '100%' }}
        >
          {CONFLICT_STRATEGIES.map(item => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
        <div style={hintStyle}>无论选择哪种方式，原文件都不会被覆盖。</div>
      </div>

      <details>
        <summary style={{ cursor: 'pointer', fontSize: '13px', color: '#666' }}>
          更多设置：页面大小、页边距、PDF 排版（如需调整可展开）
        </summary>

        <div style={{ paddingTop: '16px' }}>
          <div className="settings-section">
            <div className="settings-title">页面大小（转成 PDF 时生效）</div>
            <div className="settings-group">
              {PAGE_SIZES.map(item => (
                <button
                  key={item.value}
                  type="button"
                  style={optionButton(settings.pageSize === item.value)}
                  onClick={() => onSettingsChange({ pageSize: item.value })}
                >{item.label}</button>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-title">页边距（转成 PDF 时生效）</div>
            <div className="settings-group">
              {MARGINS.map(item => (
                <button
                  key={item.value}
                  type="button"
                  style={optionButton(settings.margins === item.value)}
                  onClick={() => onSettingsChange({ margins: item.value })}
                >{item.label}</button>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-title">PDF 排版样式</div>
            <div className="settings-group">
              {THEMES.map(item => (
                <button
                  key={item.value}
                  type="button"
                  style={optionButton(settings.pdfTheme === item.value)}
                  onClick={() => onSettingsChange({ pdfTheme: item.value })}
                >{item.label}</button>
              ))}
            </div>
            <div style={hintStyle}>深色代码样式适合带代码块的文档，打印时保留深色背景。</div>
          </div>
        </div>
      </details>
    </div>
  );
};

export default ConversionSettings;
