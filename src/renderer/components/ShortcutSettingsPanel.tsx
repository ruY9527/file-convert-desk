import React from 'react';
import { AppSettings } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import {
  DEFAULT_SHORTCUTS,
  findShortcutConflicts,
  normalizeShortcut,
  ShortcutActionId
} from '../utils/shortcuts';

interface ShortcutSettingsPanelProps {
  settings: AppSettings;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
}

const ACTION_KEYS: ShortcutActionId[] = [
  'commandPalette',
  'addFiles',
  'pasteClipboard',
  'startConvert',
  'toggleSidebar',
  'openSettings'
];

/** v4.2 阶段 2：自定义快捷键编辑器与实时冲突检测 */
const ShortcutSettingsPanel: React.FC<ShortcutSettingsPanelProps> = ({ settings, onSettingsChange }) => {
  const { t } = useTranslation();
  const currentMap: Partial<Record<ShortcutActionId, string>> =
    (settings.customShortcuts as Partial<Record<ShortcutActionId, string>>) || {};
  const conflicts = findShortcutConflicts(currentMap);
  const conflictActionSet = new Set(conflicts.flatMap(c => c.actions));

  const actionLabel = (id: ShortcutActionId): string => {
    switch (id) {
      case 'commandPalette': return t('shortcutCommandPalette');
      case 'addFiles': return t('shortcutAddFiles');
      case 'pasteClipboard': return t('shortcutPasteClipboard');
      case 'startConvert': return t('shortcutStartConvert');
      case 'toggleSidebar': return t('shortcutToggleSidebar');
      case 'openSettings': return t('shortcutSettings');
    }
  };

  const updateKey = (id: ShortcutActionId, raw: string) => {
    const normalized = normalizeShortcut(raw);
    const next: Record<string, string> = { ...currentMap };
    if (!normalized || normalized === DEFAULT_SHORTCUTS[id]) {
      delete next[id];
    } else {
      next[id] = normalized;
    }
    onSettingsChange({ customShortcuts: Object.keys(next).length > 0 ? next : undefined });
  };

  const handleReset = () => {
    onSettingsChange({ customShortcuts: undefined });
  };

  return (
    <div style={{ marginTop: '14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <div className="settings-title" style={{ margin: 0 }}>{t('customShortcutsTitle')}</div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleReset}>
          {t('customShortcutsReset')}
        </button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {ACTION_KEYS.map(id => {
          const val = currentMap[id] || DEFAULT_SHORTCUTS[id];
          const isConflict = conflictActionSet.has(id);
          return (
            <label
              key={id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: '12px',
                color: isConflict ? 'var(--color-danger, #dc2626)' : undefined
              }}
            >
              <span>{actionLabel(id)}</span>
              <input
                type="text"
                className="input"
                defaultValue={val}
                key={`${id}:${val}`}
                onBlur={e => updateKey(id, e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') updateKey(id, (e.target as HTMLInputElement).value); }}
                style={{ width: '160px', fontFamily: 'monospace' }}
                placeholder={DEFAULT_SHORTCUTS[id]}
              />
            </label>
          );
        })}
      </div>
      {conflicts.length > 0 && (
        <div style={{ fontSize: '12px', color: 'var(--color-danger, #dc2626)', marginTop: '6px' }}>
          {t('customShortcutsConflict', { combos: conflicts.map(c => c.combo).join(', ') })}
        </div>
      )}
    </div>
  );
};

export default ShortcutSettingsPanel;
