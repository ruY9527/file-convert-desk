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

/**
 * 纯函数：清理过期记录并限制总数，按时间倒序保留最近记录。
 * v2.8：所有 starred === true 的收藏记录豁免 30 天过期与 500 条上限裁剪。
 */
export function pruneHistory(entries: HistoryEntry[], now: number = Date.now()): HistoryEntry[] {
  const cutoff = now - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const valid = entries.filter(entry => Number.isFinite(Date.parse(entry.createdAt)));
  const starred = valid.filter(entry => entry.starred === true);
  const regular = valid
    .filter(entry => entry.starred !== true && Date.parse(entry.createdAt) >= cutoff)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, HISTORY_MAX);
  return [...starred, ...regular].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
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
  return pruneHistory(list.filter(isValidEntry).map(entry => ({
    ...entry,
    schemaVersion: HISTORY_SCHEMA_VERSION,
    starred: entry.starred === true,
    tags: Array.isArray(entry.tags) ? entry.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    note: typeof entry.note === 'string' ? entry.note : ''
  })));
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

export interface HistoryMetaPatch {
  starred?: boolean;
  tags?: string[];
  note?: string;
}

/** 更新单条历史记录的星标/标签/备注，返回更新后的完整列表 */
export function updateHistoryMeta(userDataDir: string, id: string, patch: HistoryMetaPatch): HistoryEntry[] {
  const entries = loadHistory(userDataDir).map(entry => {
    if (entry.id !== id) return entry;
    const next: HistoryEntry = { ...entry };
    if (typeof patch.starred === 'boolean') next.starred = patch.starred;
    if (Array.isArray(patch.tags)) {
      next.tags = Array.from(new Set(
        patch.tags
          .filter((tag): tag is string => typeof tag === 'string')
          .map(tag => tag.trim().slice(0, 40))
          .filter(Boolean)
      )).slice(0, 20);
    }
    if (typeof patch.note === 'string') next.note = patch.note.slice(0, 2000);
    return next;
  });
  return saveHistory(userDataDir, entries);
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** 导出历史记录：CSV 带 UTF-8 BOM 防 Excel 乱码，或 JSON */
export function exportHistory(
  userDataDir: string,
  format: 'csv' | 'json'
): { content: string; filePath?: string } {
  const entries = loadHistory(userDataDir);
  if (format === 'json') {
    return { content: JSON.stringify({ schemaVersion: HISTORY_SCHEMA_VERSION, entries }, null, 2) };
  }
  const header = ['时间', '源文件名', '源格式', '目标格式', '状态', '输出路径', '星标', '标签', '备注', '错误信息'];
  const rows = entries.map(entry => [
    entry.createdAt,
    entry.sourceName,
    entry.sourceFormat,
    entry.targetFormat,
    entry.status,
    entry.outputPath || '',
    entry.starred ? '是' : '否',
    (entry.tags || []).join('; '),
    entry.note || '',
    entry.error || ''
  ].map(csvCell).join(','));
  return { content: '\uFEFF' + [header.map(csvCell).join(','), ...rows].join('\r\n') };
}
