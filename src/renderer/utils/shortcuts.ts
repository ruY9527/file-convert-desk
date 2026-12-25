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

/** 合并用户自定义快捷键与默认快捷键 */
export function getEffectiveShortcuts(
  custom?: Record<string, string> | null
): Record<ShortcutActionId, string> {
  const merged: Record<ShortcutActionId, string> = { ...DEFAULT_SHORTCUTS };
  if (!custom) return merged;
  for (const id of Object.keys(DEFAULT_SHORTCUTS) as ShortcutActionId[]) {
    const raw = custom[id];
    if (typeof raw === 'string' && raw.trim()) {
      const norm = normalizeShortcut(raw);
      if (norm) merged[id] = norm;
    }
  }
  return merged;
}

/** 判断键盘事件是否匹配规范化后的快捷键组合 */
export function matchesShortcutEvent(
  event: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean },
  combo: string
): boolean {
  const norm = normalizeShortcut(combo);
  if (!norm) return false;
  const parts = norm.split('+');
  const key = parts[parts.length - 1];
  const wantMod = parts.includes('Mod');
  const wantShift = parts.includes('Shift');
  const wantAlt = parts.includes('Alt');

  const hasMod = Boolean(event.ctrlKey || event.metaKey);
  if (hasMod !== wantMod) return false;
  if (Boolean(event.shiftKey) !== wantShift) return false;
  if (Boolean(event.altKey) !== wantAlt) return false;

  const evKey = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  return evKey.toLowerCase() === key.toLowerCase();
}

/** 格式化快捷键供帮助弹窗展示 */
export function formatShortcutDisplay(combo: string): string {
  return normalizeShortcut(combo)
    .replace(/\bMod\b/g, 'Ctrl / ⌘')
    .replace(/\+/g, ' + ');
}
