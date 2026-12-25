/**
 * v4.0 阶段 3：可自定义快捷键配置与实时冲突检测（纯前端、零依赖）。
 */
export type ShortcutActionId =
  | 'commandPalette'
  | 'addFiles'
  | 'pasteClipboard'
  | 'startConvert'
  | 'toggleSidebar'
  | 'openSettings';

export interface ShortcutBinding {
  id: ShortcutActionId;
  combo: string;
}

export const DEFAULT_SHORTCUTS: Record<ShortcutActionId, string> = {
  commandPalette: 'Mod+K',
  addFiles: 'Mod+O',
  pasteClipboard: 'Mod+V',
  startConvert: 'Mod+Enter',
  toggleSidebar: 'Mod+B',
  openSettings: 'Mod+,'
};

/** 规范化快捷键字符串（如 ctrl+shift+k → Mod+Shift+K） */
export function normalizeShortcut(raw: string): string {
  const parts = (raw || '')
    .split('+')
    .map(p => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  const mods = new Set<string>();
  let key = '';
  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'ctrl' || low === 'cmd' || low === 'meta' || low === 'command' || low === 'mod' || low === 'cmdorctrl') {
      mods.add('Mod');
    } else if (low === 'shift') {
      mods.add('Shift');
    } else if (low === 'alt' || low === 'option') {
      mods.add('Alt');
    } else {
      key = part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1);
    }
  }
  const ordered = ['Mod', 'Shift', 'Alt'].filter(m => mods.has(m));
  if (key) ordered.push(key);
  return ordered.join('+');
}

/** 检测快捷键映射中的冲突组 */
export function findShortcutConflicts(
  map: Partial<Record<ShortcutActionId, string>>
): { combo: string; actions: ShortcutActionId[] }[] {
  const merged: Record<ShortcutActionId, string> = { ...DEFAULT_SHORTCUTS, ...map };
  const byCombo = new Map<string, ShortcutActionId[]>();
  for (const [id, raw] of Object.entries(merged) as [ShortcutActionId, string][]) {
    const norm = normalizeShortcut(raw);
    if (!norm) continue;
    const list = byCombo.get(norm) || [];
    list.push(id);
    byCombo.set(norm, list);
  }
  return Array.from(byCombo.entries())
    .filter(([, actions]) => actions.length > 1)
    .map(([combo, actions]) => ({ combo, actions }));
}
