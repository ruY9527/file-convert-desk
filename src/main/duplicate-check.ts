import * as fs from 'fs';
import { ConversionOptions, FileFormat, HistoryEntry } from '../types';
import { ConversionJob, dedupKeyFromOptions, normalizeDedupPath } from './job-queue';

export type DuplicateStatus = 'none' | 'active' | 'recent-completed';

export interface DuplicateCheckItem {
  inputPath: string;
  targetFormat: FileFormat;
  options?: ConversionOptions;
}

export interface DuplicateCheckResult {
  status: DuplicateStatus;
  dedupKey: string;
  inputPath: string;
  /** status==='active'：队列中/运行中同配置任务（含来源与实时进度） */
  activeJob?: ConversionJob;
  /** status==='recent-completed'：近期已完成且源文件未修改、输出仍存在的历史记录 */
  recentEntry?: HistoryEntry;
}

export interface DuplicateCheckDeps {
  findActiveDuplicate: (dedupKey: string) => ConversionJob | undefined;
  history: HistoryEntry[];
  stat?: (filePath: string) => { mtimeMs: number; size: number } | undefined;
  exists?: (filePath: string) => boolean;
}

const defaultStat = (filePath: string): { mtimeMs: number; size: number } | undefined => {
  try {
    const s = fs.statSync(filePath);
    return { mtimeMs: s.mtimeMs, size: s.size };
  } catch {
    return undefined;
  }
};

const defaultExists = (filePath: string): boolean => {
  try { return fs.existsSync(filePath); } catch { return false; }
};

/**
 * 单项重复检测（强提醒 + 软提醒）：
 * 1. 先查 pending/running 中相同 dedupKey 的活跃任务 → 'active'；
 * 2. 再查近期成功历史：同规范化源路径 + 同目标格式 + 源文件 mtimeMs/size 未变 + 输出文件仍存在 → 'recent-completed'；
 * 3. 旧历史记录缺失 sourceMtimeMs/sourceSize 时绝不触发软拦截，避免误判。
 */
export function checkDuplicateItem(item: DuplicateCheckItem, deps: DuplicateCheckDeps): DuplicateCheckResult {
  const options: ConversionOptions = { ...(item.options || {}), targetFormat: item.targetFormat };
  const dedupKey = dedupKeyFromOptions(item.inputPath, options);
  const activeJob = deps.findActiveDuplicate(dedupKey);
  if (activeJob) {
    return { status: 'active', dedupKey, inputPath: item.inputPath, activeJob: { ...activeJob } };
  }

  const stat = (deps.stat || defaultStat)(item.inputPath);
  if (!stat) return { status: 'none', dedupKey, inputPath: item.inputPath };
  const normalizedInput = normalizeDedupPath(item.inputPath);
  const exists = deps.exists || defaultExists;
  const recentEntry = deps.history.find(entry => {
    if (entry.status !== 'success' || !entry.outputPath) return false;
    if (entry.targetFormat !== item.targetFormat) return false;
    if (typeof entry.sourceMtimeMs !== 'number' || typeof entry.sourceSize !== 'number') return false;
    if (normalizeDedupPath(entry.sourcePath) !== normalizedInput) return false;
    if (stat.mtimeMs !== entry.sourceMtimeMs || stat.size !== entry.sourceSize) return false;
    return exists(entry.outputPath!);
  });
  if (recentEntry) {
    return { status: 'recent-completed', dedupKey, inputPath: item.inputPath, recentEntry };
  }
  return { status: 'none', dedupKey, inputPath: item.inputPath };
}

export function checkDuplicates(items: DuplicateCheckItem[], deps: DuplicateCheckDeps): DuplicateCheckResult[] {
  return items.map(item => checkDuplicateItem(item, deps));
}
