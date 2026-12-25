import { normalizeSettings } from '../src/main/settings-store';
import {
  formatShortcutDisplay,
  getEffectiveShortcuts,
  matchesShortcutEvent
} from '../src/renderer/utils/shortcuts';

describe('v4.3 Phase 1: Custom Shortcuts Runtime Loop', () => {
  test('settings-store 规范化并完整保留 customShortcuts', () => {
    const normalized = normalizeSettings({
      customShortcuts: {
        commandPalette: '  Mod+Shift+P  ',
        addFiles: 'Ctrl+Alt+O',
        empty: '   '
      }
    });
    expect(normalized.customShortcuts).toEqual({
      commandPalette: 'Mod+Shift+P',
      addFiles: 'Ctrl+Alt+O'
    });
  });

  test('getEffectiveShortcuts / matchesShortcutEvent / formatShortcutDisplay 工作正常', () => {
    const active = getEffectiveShortcuts({ commandPalette: 'ctrl+shift+p' });
    expect(active.commandPalette).toBe('Mod+Shift+P');
    expect(formatShortcutDisplay(active.commandPalette)).toBe('Ctrl / ⌘ + Shift + P');

    expect(matchesShortcutEvent({ key: 'p', ctrlKey: true, shiftKey: true }, active.commandPalette)).toBe(true);
    expect(matchesShortcutEvent({ key: 'p', metaKey: true, shiftKey: true }, active.commandPalette)).toBe(true);
    expect(matchesShortcutEvent({ key: 'p', ctrlKey: true, shiftKey: false }, active.commandPalette)).toBe(false);
    expect(matchesShortcutEvent({ key: 'k', ctrlKey: true }, active.commandPalette)).toBe(false);
  });
});
