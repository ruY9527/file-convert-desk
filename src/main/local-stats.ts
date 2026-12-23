/**
 * 纯本地统计（v2.5 阶段 4）：仅读取 history.json / presets.json 与本地文件元信息，
 * 零网络请求、零遥测。
 */
import * as fs from 'fs';
import { HistoryEntry } from '../types';
import { loadHistory } from './history-store';
import { listPresets } from './preset-store';
import { ConversionPreset } from '../types';

export interface LocalStats {
  totalSuccess: number;
  topRoute: string;
  pdfSavedBytes: number;
  recent: HistoryEntry[];
  presets: ConversionPreset[];
}

/** 纯函数：由历史条目与体积查询器计算统计，便于单元测试 */
export function computeLocalStats(
  entries: HistoryEntry[],
  presets: ConversionPreset[],
  sizeOf: (filePath: string) => number = p => {
    try { return fs.statSync(p).size; } catch { return 0; }
  }
): LocalStats {
  const successes = entries.filter(e => e.status === 'success');
  const routeCounts = new Map<string, number>();
  for (const entry of successes) {
    const route = `${entry.sourceFormat.toUpperCase()} → ${entry.targetFormat.toUpperCase()}`;
    routeCounts.set(route, (routeCounts.get(route) || 0) + 1);
  }
  let topRoute = '—';
  let topCount = 0;
  for (const [route, count] of routeCounts) {
    if (count > topCount) { topRoute = route; topCount = count; }
  }
  let pdfSavedBytes = 0;
  for (const entry of successes) {
    if (entry.targetFormat !== 'pdf' || !entry.outputPath || !entry.sourcePath) continue;
    const inputSize = sizeOf(entry.sourcePath);
    const outputSize = sizeOf(entry.outputPath);
    if (inputSize > outputSize && outputSize > 0) pdfSavedBytes += inputSize - outputSize;
  }
  return {
    totalSuccess: successes.length,
    topRoute,
    pdfSavedBytes,
    recent: entries.slice(0, 3),
    presets
  };
}

export function readLocalStats(userDataDir: string): LocalStats {
  return computeLocalStats(loadHistory(userDataDir), listPresets(userDataDir));
}
