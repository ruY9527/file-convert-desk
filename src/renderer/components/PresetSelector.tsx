import React, { useState } from 'react';
import { AppSettings, ConversionPreset } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { useDialogs } from './DialogProvider';

interface PresetSelectorProps {
  presets: ConversionPreset[];
  settings: AppSettings;
  targetFormat: string;
  onApplyPreset: (preset: ConversionPreset) => void;
  onSavePreset: (name: string) => void;
  onRenamePreset: (id: string, name: string) => void;
  onDeletePreset: (id: string) => void;
  onExportPresets: () => void;
  onImportPresets: () => void;
}

const PresetSelector: React.FC<PresetSelectorProps> = ({
  presets,
  settings,
  targetFormat,
  onApplyPreset,
  onSavePreset,
  onRenamePreset,
  onDeletePreset,
  onExportPresets,
  onImportPresets
}) => {
  const { t } = useTranslation();
  const { prompt } = useDialogs();
  const [manageOpen, setManageOpen] = useState(false);
  const [selectedId, setSelectedId] = useState('');

  const applyPreset = (id: string) => {
    setSelectedId(id);
    const preset = presets.find(p => p.id === id);
    if (preset) onApplyPreset(preset);
  };

  const saveCurrent = async () => {
    const name = await prompt({ title: t('presetNamePrompt') });
    if (name && name.trim()) onSavePreset(name.trim());
  };

  const renamePreset = async (id: string, currentName: string) => {
    const name = await prompt({ title: t('presetRename'), defaultValue: currentName });
    if (name && name.trim()) onRenamePreset(id, name.trim());
  };

  return (
    <div className="settings-section">
      <div className="settings-title">{t('presetTitle')}</div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          className="select"
          value={selectedId}
          onChange={(e) => applyPreset(e.target.value)}
          style={{ flex: 1, minWidth: '160px' }}
        >
          <option value="">{t('presetSelect')}</option>
          {presets.map(preset => (
            <option key={preset.id} value={preset.id}>
              {preset.name}{preset.builtin ? ` · ${t('presetBuiltin')}` : ''}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-secondary btn-sm" onClick={saveCurrent}>
          {t('presetSaveCurrent')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setManageOpen(prev => !prev)}>
          {t('presetManage')}
        </button>
      </div>

      {manageOpen && (
        <div style={{
          marginTop: '10px', padding: '12px', border: '1px solid var(--border-color)',
          borderRadius: '6px', background: 'var(--bg-muted)'
        }}>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onExportPresets}>
              {t('presetExport')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onImportPresets}>
              {t('presetImport')}
            </button>
          </div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {presets.map(preset => (
              <li key={preset.id} style={{
                display: 'flex', alignItems: 'center', gap: '8px',
                padding: '6px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: '13px'
              }}>
                <span style={{ flex: 1 }}>
                  {preset.name}
                  {preset.description ? ` — ${preset.description}` : ''}
                </span>
                {!preset.builtin && (
                  <>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void renamePreset(preset.id, preset.name)}>
                      {t('presetRename')}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDeletePreset(preset.id)}>
                      {t('presetDelete')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px' }}>
        {t('settingsTitle')}: {targetFormat.toUpperCase()} · {settings.pdfTheme}
      </div>
    </div>
  );
};

export default PresetSelector;
