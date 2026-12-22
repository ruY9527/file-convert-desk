import * as fs from 'fs';
import * as path from 'path';
import { HistoryEntry } from '../types';

export type HistoryStatus = HistoryEntry['status'];
export type { HistoryEntry };

export const HISTORY_MAX = 500;
export const HISTORY_RETENTION_DAYS = 30;

/** 纯函数：清理过期记录并限制总数，按时间倒序保留最近记录 */
export function pruneHistory(entries: HistoryEntry[], now: number = Date.now()): HistoryEntry[] {
  const cutoff = now - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  return entries
    .filter(entry => {
      const created = Date.parse(entry.createdAt);
      return Number.isFinite(created) && created >= cutoff;
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, HISTORY_MAX);
}

function isValidEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<HistoryEntry>;
  return typeof entry.id === 'string' &&
    typeof entry.sourcePath === 'string' &&
    typeof entry.sourceName === 'string' &&
    typeof entry.createdAt === 'string' &&
    (entry.status === 'success' || entry.status === 'error');
}

export function getHistoryPath(userDataDir: string): string {
  return path.join(userDataDir, 'history.json');
}

export function loadHistory(userDataDir: string): HistoryEntry[] {
  try {
    const file = getHistoryPath(userDataDir);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (!Array.isArray(parsed)) return [];
    return pruneHistory(parsed.filter(isValidEntry));
  } catch (error) {
    console.error('读取历史记录失败:', error);
    return [];
  }
}

export function saveHistory(userDataDir: string, entries: HistoryEntry[]): HistoryEntry[] {
  const next = pruneHistory(entries);
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(getHistoryPath(userDataDir), JSON.stringify(next, null, 2), 'utf-8');
  } catch (error) {
    console.error('保存历史记录失败:', error);
  }
  return next;
}

export function addHistory(userDataDir: string, entry: HistoryEntry): HistoryEntry[] {
  return saveHistory(userDataDir, [entry, ...loadHistory(userDataDir)]);
}

export function removeHistory(userDataDir: string, id: string): HistoryEntry[] {
  return saveHistory(userDataDir, loadHistory(userDataDir).filter(entry => entry.id !== id));
}

export function clearHistory(userDataDir: string): HistoryEntry[] {
  return saveHistory(userDataDir, []);
}
