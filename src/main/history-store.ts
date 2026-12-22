import * as fs from 'fs';
import * as path from 'path';
import { HistoryEntry } from '../types';
import { backupLegacyFile, needsMigration } from './settings-store';

export type HistoryStatus = HistoryEntry['status'];
export type { HistoryEntry };

export const HISTORY_MAX = 500;
export const HISTORY_RETENTION_DAYS = 30;
export const HISTORY_SCHEMA_VERSION = 2;

export interface HistoryFile {
  schemaVersion: number;
  entries: HistoryEntry[];
}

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

/** 兼容 v1.x 纯数组与 v2 包装对象两种结构，补齐 schemaVersion */
export function migrateHistory(raw: unknown): HistoryEntry[] {
  const list = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object' && Array.isArray((raw as HistoryFile).entries)
      ? (raw as HistoryFile).entries
      : []);
  return pruneHistory(list.filter(isValidEntry).map(entry => ({ ...entry, schemaVersion: HISTORY_SCHEMA_VERSION })));
}

export function getHistoryPath(userDataDir: string): string {
  return path.join(userDataDir, 'history.json');
}

export function getHistoryBackupPath(userDataDir: string): string {
  return path.join(userDataDir, 'history.v1.bak.json');
}

export function loadHistory(userDataDir: string): HistoryEntry[] {
  try {
    const file = getHistoryPath(userDataDir);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const entries = migrateHistory(parsed);
    if (needsMigration(parsed)) {
      backupLegacyFile(file, getHistoryBackupPath(userDataDir));
      fs.writeFileSync(file, JSON.stringify({ schemaVersion: HISTORY_SCHEMA_VERSION, entries }, null, 2), 'utf-8');
    }
    return entries;
  } catch (error) {
    console.error('读取历史记录失败:', error);
    return [];
  }
}

export function saveHistory(userDataDir: string, entries: HistoryEntry[]): HistoryEntry[] {
  const next = pruneHistory(entries);
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    const payload: HistoryFile = { schemaVersion: HISTORY_SCHEMA_VERSION, entries: next };
    fs.writeFileSync(getHistoryPath(userDataDir), JSON.stringify(payload, null, 2), 'utf-8');
  } catch (error) {
    console.error('保存历史记录失败:', error);
  }
  return next;
}

export function addHistory(userDataDir: string, entry: HistoryEntry): HistoryEntry[] {
  return saveHistory(userDataDir, [{ ...entry, schemaVersion: HISTORY_SCHEMA_VERSION }, ...loadHistory(userDataDir)]);
}

export function removeHistory(userDataDir: string, id: string): HistoryEntry[] {
  return saveHistory(userDataDir, loadHistory(userDataDir).filter(entry => entry.id !== id));
}

export function clearHistory(userDataDir: string): HistoryEntry[] {
  return saveHistory(userDataDir, []);
}
