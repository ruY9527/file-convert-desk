import React from 'react';
import { AppSettings, ConversionPreset, SystemPaths } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { LOCALES } from '../../i18n';
import PresetSelector from './PresetSelector';
import AiSettingsPanel from './AiSettingsPanel';
import WatchFolderPanel from './WatchFolderPanel';
import SystemIntegrationPanel from './SystemIntegrationPanel';

interface ConversionSettingsProps {
  settings: AppSettings;
  systemPaths: SystemPaths;
  presets: ConversionPreset[];
  targetFormat: string;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  onApplyPreset: (preset: ConversionPreset) => void;
  onSavePreset: (name: string) => void;
  onRenamePreset: (id: string, name: string) => void;
  onDeletePreset: (id: string) => void;
  onExportPresets: () => void;
  onImportPresets: () => void;
}

const OUTPUT_MODE_KEYS: { value: AppSettings['outputMode']; key: 'outputSameDir' | 'outputDownloads' | 'outputDesktop' | 'outputCustom' }[] = [
  { value: 'same-dir', key: 'outputSameDir' },
  { value: 'downloads', key: 'outputDownloads' },
  { value: 'desktop', key: 'outputDesktop' },
  { value: 'custom', key: 'outputCustom' }
];

const CONFLICT_KEYS: { value: AppSettings['conflictStrategy']; key: 'conflictAutoNumber' | 'conflictSuffix' | 'conflictConfirm' }[] = [
  { value: 'auto-number', key: 'conflictAutoNumber' },
  { value: 'suffix-converted', key: 'conflictSuffix' },
  { value: 'overwrite-confirm', key: 'conflictConfirm' }
];

const THEME_KEYS: { value: AppSettings['pdfTheme']; key: 'themeClean' | 'themeAcademic' | 'themeDarkCode' }[] = [
  { value: 'clean', key: 'themeClean' },
  { value: 'academic', key: 'themeAcademic' },
  { value: 'dark-code', key: 'themeDarkCode' }
];

const optionButton = (active: boolean): React.CSSProperties => ({
  padding: '8px 14px',
  border: '1px solid ' + (active ? 'var(--primary-color)' : 'var(--border-color)'),
  borderRadius: '6px',
  background: active ? 'var(--primary-color)' : 'var(--bg-surface)',
  color: active ? 'var(--text-inverse)' : 'var(--text-color)',
  cursor: 'pointer',
  fontSize: '13px'
});

const hintStyle: React.CSSProperties = {
  fontSize: '12px',
  color: 'var(--text-muted)',
  marginTop: '8px',
  wordBreak: 'break-all'
};

const ConversionSettings: React.FC<ConversionSettingsProps> = ({
  settings,
  systemPaths,
  presets,
  targetFormat,
  onSettingsChange,
  onApplyPreset,
  onSavePreset,
  onRenamePreset,
  onDeletePreset,
  onExportPresets,
  onImportPresets
}) => {
  const { t } = useTranslation();
  const isElectron = !!window.electronAPI;

  const outputHint = (() => {
    if (!isElectron) return t('noticeBrowserDownload');
    switch (settings.outputMode) {
      case 'same-dir': return t('outputSameDir');
      case 'desktop': return systemPaths.desktop ? `${t('saveLocation')}：${systemPaths.desktop}` : '…';
      case 'custom': return settings.customOutputDir ? `${t('saveLocation')}：${settings.customOutputDir}` : t('outputCustom');
      default: return systemPaths.downloads ? `${t('saveLocation')}：${systemPaths.downloads}` : '…';
    }
  })();

  const chooseCustomDir = async () => {
    if (!window.electronAPI) {
      alert(t('noticeBrowserDownload'));
      return;
    }
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) onSettingsChange({ customOutputDir: dir, outputMode: 'custom' });
  };

  return (
    <div className="card">
      <h3 style={{ marginBottom: '16px' }}>{t('settingsTitle')}</h3>

      <PresetSelector
        presets={presets}
        settings={settings}
        targetFormat={targetFormat}
        onApplyPreset={onApplyPreset}
        onSavePreset={onSavePreset}
        onRenamePreset={onRenamePreset}
        onDeletePreset={onDeletePreset}
        onExportPresets={onExportPresets}
        onImportPresets={onImportPresets}
      />

      <div className="settings-section">
        <div className="settings-title">{t('languageTitle')}</div>
        <div className="settings-group">
          {LOCALES.map(item => (
            <button
              key={item.value}
              type="button"
              style={optionButton(settings.locale === item.value)}
              onClick={() => onSettingsChange({ locale: item.value })}
            >{item.label}</button>
          ))}
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-title">{t('themeModeTitle')}</div>
        <div className="settings-group">
          {(['system', 'light', 'dark'] as const).map(mode => (
            <button
              key={mode}
              type="button"
              style={optionButton(settings.themeMode === mode)}
              onClick={() => onSettingsChange({ themeMode: mode })}
            >
              {t(mode === 'system' ? 'themeSystem' : mode === 'light' ? 'themeLight' : 'themeDark')}
            </button>
          ))}
        </div>
        <div style={hintStyle}>{t('themeModeHint')}</div>
      </div>

      <div className="settings-section">
        <div className="settings-title">{t('concurrencyTitle')}</div>
        <div className="settings-group">
          {([1, 2, 4] as const).map(value => (
            <button
              key={value}
              type="button"
              style={optionButton(settings.concurrency === value)}
              onClick={() => onSettingsChange({ concurrency: value })}
            >
              {t(value === 1 ? 'concurrencyLow' : value === 2 ? 'concurrencyStandard' : 'concurrencyHigh')}
            </button>
          ))}
        </div>
        <div style={hintStyle}>{t('concurrencyHint')}</div>
      </div>

      <div className="settings-section">
        <div className="settings-title">{t('saveLocation')}</div>
        <div className="settings-group">
          {OUTPUT_MODE_KEYS.map(mode => (
            <button
              key={mode.value}
              type="button"
              style={optionButton(settings.outputMode === mode.value)}
              onClick={() => onSettingsChange({ outputMode: mode.value })}
            >
              {t(mode.key)}
            </button>
          ))}
        </div>
        {settings.outputMode === 'custom' && (
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <input
              type="text"
              value={settings.customOutputDir}
              onChange={(e) => onSettingsChange({ customOutputDir: e.target.value })}
              placeholder={t('chooseFolder')}
              style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border-default)', fontSize: '13px', minWidth: 0 }}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={chooseCustomDir}>
              {t('chooseFolder')}
            </button>
          </div>
        )}
        <div style={hintStyle}>{outputHint}</div>
      </div>

      <div className="settings-section">
        <div className="settings-title">{t('conflictTitle')}</div>
        <select
          className="format-select"
          value={settings.conflictStrategy}
          onChange={(e) => onSettingsChange({ conflictStrategy: e.target.value as AppSettings['conflictStrategy'] })}
          style={{ width: '100%' }}
        >
          {CONFLICT_KEYS.map(item => (
            <option key={item.value} value={item.value}>{t(item.key)}</option>
          ))}
        </select>
        <div style={hintStyle}>{t('conflictHint')}</div>
      </div>

      <details>
        <summary style={{ cursor: 'pointer', fontSize: '13px', color: 'var(--text-secondary)' }}>
          {t('advancedSettings')}
        </summary>

        <div style={{ paddingTop: '16px' }}>
          <div className="settings-section">
            <div className="settings-title">{t('pageSizeTitle')}</div>
            <div className="settings-group">
              {(['A4', 'Letter'] as const).map(size => (
                <button
                  key={size}
                  type="button"
                  style={optionButton(settings.pageSize === size)}
                  onClick={() => onSettingsChange({ pageSize: size })}
                >{size}</button>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-title">{t('orientationTitle')}</div>
            <div className="settings-group">
              {(['portrait', 'landscape'] as const).map(orientation => (
                <button
                  key={orientation}
                  type="button"
                  style={optionButton(settings.defaultOrientation === orientation)}
                  onClick={() => onSettingsChange({ defaultOrientation: orientation })}
                >{t(orientation === 'portrait' ? 'orientationPortrait' : 'orientationLandscape')}</button>
              ))}
            </div>
            <div style={hintStyle}>{t('orientationHint')}</div>
          </div>

          <div className="settings-section">
            <div className="settings-title">{t('marginsTitle')}</div>
            <div className="settings-group">
              {(['narrow', 'normal', 'wide'] as const).map(m => (
                <button
                  key={m}
                  type="button"
                  style={optionButton(settings.margins === m)}
                  onClick={() => onSettingsChange({ margins: m })}
                >{t(m === 'narrow' ? 'marginNarrow' : m === 'normal' ? 'marginNormal' : 'marginWide')}</button>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-title">{t('themeTitle')}</div>
            <div className="settings-group">
              {THEME_KEYS.map(item => (
                <button
                  key={item.value}
                  type="button"
                  style={optionButton(settings.pdfTheme === item.value)}
                  onClick={() => onSettingsChange({ pdfTheme: item.value })}
                >{t(item.key)}</button>
              ))}
            </div>
            <div style={hintStyle}>{t('themeHint')}</div>
          </div>
        </div>
      </details>

      {isElectron && <AiSettingsPanel settings={settings} onSettingsChange={onSettingsChange} />}
      {isElectron && (
        <WatchFolderPanel
          settings={settings}
          presets={presets}
          onSettingsChange={onSettingsChange}
        />
      )}
      {isElectron && (
        <SystemIntegrationPanel
          settings={settings}
          onSettingsChange={onSettingsChange}
        />
      )}
    </div>
  );
};

export default ConversionSettings;
