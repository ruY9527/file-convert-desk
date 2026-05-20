import React from 'react';

interface ConversionSettingsProps {
  defaultOutputDir: string;
  onDefaultOutputDirChange: (dir: string) => void;
}

const ConversionSettings: React.FC<ConversionSettingsProps> = ({
  defaultOutputDir,
  onDefaultOutputDirChange
}) => {
  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>保存设置</h3>

      <div className="settings-section">
        <div className="settings-title">默认保存路径</div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            type="text"
            value={defaultOutputDir}
            onChange={(e) => onDefaultOutputDirChange(e.target.value)}
            placeholder="Downloads"
            style={{
              flex: 1,
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid #d9d9d9',
              fontSize: '13px'
            }}
          />
          <button
            className="btn btn-secondary btn-sm"
            onClick={async () => {
              if (window.electronAPI) {
                const dir = await window.electronAPI.selectFolder();
                if (dir) onDefaultOutputDirChange(dir);
              } else if ('showDirectoryPicker' in window) {
                try {
                  const handle = await (window as any).showDirectoryPicker();
                  onDefaultOutputDirChange(handle.name);
                } catch {}
              } else {
                alert('当前浏览器不支持文件夹选择，请手动输入路径');
              }
            }}
          >
            选择文件夹
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConversionSettings;
