import * as fs from 'fs';
import * as path from 'path';
import { WatchFolderRule } from '../types';

/** 临时文件/隐藏文件忽略规则 */
const TEMP_PATTERNS = [/^~ \$/, /^~\$/, /\.tmp$/i, /\.part$/i, /\.crdownload$/i, /\.partial$/i];

export function isTempOrHidden(fileName: string): boolean {
  if (fileName.startsWith('.') || fileName.startsWith('~$')) return true;
  return TEMP_PATTERNS.some(pattern => pattern.test(fileName));
}

/** 校验规则：输入/输出目录不可相同、不可互相嵌套导致死循环 */
export function isRuleValid(rule: WatchFolderRule): { valid: boolean; reason?: string } {
  if (!rule.inputDir || !rule.outputDir) return { valid: false, reason: '文件夹不能为空' };
  const input = path.resolve(rule.inputDir).toLowerCase();
  const output = path.resolve(rule.outputDir).toLowerCase();
  if (input === output) return { valid: false, reason: '输入和输出不能是同一个文件夹' };
  if (output.startsWith(input + path.sep)) return { valid: false, reason: '输出文件夹不能在输入文件夹里面' };
  if (input.startsWith(output + path.sep)) return { valid: false, reason: '输入文件夹不能在输出文件夹里面' };
  return { valid: true };
}

export interface FileFingerprint {
  size: number;
  mtimeMs: number;
}

export function getFingerprint(filePath: string): FileFingerprint | null {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    return { size: stat.size, mtimeMs: stat.mtimeMs };
  } catch {
    return null;
  }
}

/** 800ms 两次 stat 大小一致即视为写入完成 */
export function isStable(first: FileFingerprint | null, second: FileFingerprint | null): boolean {
  return !!first && !!second && first.size === second.size;
}

/** 指纹去重：同一文件同一大小只处理一次 */
export function createDeduplicator(): {
  seen: (filePath: string, fingerprint: FileFingerprint) => boolean;
  clear: () => void;
  size: () => number;
} {
  const processed = new Map<string, FileFingerprint>();
  return {
    seen(filePath, fingerprint) {
      const previous = processed.get(filePath);
      if (previous && previous.size === fingerprint.size && previous.mtimeMs === fingerprint.mtimeMs) return true;
      processed.set(filePath, fingerprint);
      return false;
    },
    clear: () => processed.clear(),
    size: () => processed.size
  };
}

export interface WatchEvent {
  ruleId: string;
  filePath: string;
}

/** 纯逻辑：判断一个变更事件是否应进入转换队列 */
export function shouldProcess(
  filePath: string,
  rule: WatchFolderRule,
  first: FileFingerprint | null,
  second: FileFingerprint | null,
  dedup: ReturnType<typeof createDeduplicator>
): boolean {
  if (!rule.enabled) return false;
  if (isTempOrHidden(path.basename(filePath))) return false;
  if (!isStable(first, second)) return false;
  const fingerprint = second!;
  return !dedup.seen(filePath, fingerprint);
}

/** 管理所有 fs.FSWatcher，退出前统一释放 */
export class WatchManager {
  private watchers = new Map<string, fs.FSWatcher>();
  private timers = new Map<string, NodeJS.Timeout>();
  private dedup = createDeduplicator();

  start(rule: WatchFolderRule, onFile: (event: WatchEvent) => void): { started: boolean; reason?: string } {
    const validation = isRuleValid(rule);
    if (!validation.valid) return { started: false, reason: validation.reason };
    this.stop(rule.id);

    const watcher = fs.watch(rule.inputDir, (_eventType, filename) => {
      if (!filename) return;
      const filePath = path.join(rule.inputDir, filename.toString());
      if (isTempOrHidden(path.basename(filePath))) return;
      const key = `${rule.id}:${filePath}`;
      if (this.timers.has(key)) return;

      const first = getFingerprint(filePath);
      const timer = setTimeout(() => {
        this.timers.delete(key);
        const second = getFingerprint(filePath);
        if (shouldProcess(filePath, rule, first, second, this.dedup)) {
          onFile({ ruleId: rule.id, filePath });
        }
      }, 800);
      this.timers.set(key, timer);
    });
    watcher.on('error', error => console.error('热文件夹监听错误:', error));
    this.watchers.set(rule.id, watcher);
    return { started: true };
  }

  stop(ruleId: string): void {
    const watcher = this.watchers.get(ruleId);
    if (watcher) {
      watcher.close();
      this.watchers.delete(ruleId);
    }
    for (const [key, timer] of Array.from(this.timers.entries())) {
      if (key.startsWith(`${ruleId}:`)) {
        clearTimeout(timer);
        this.timers.delete(key);
      }
    }
  }

  stopAll(): void {
    for (const ruleId of Array.from(this.watchers.keys())) this.stop(ruleId);
    this.dedup.clear();
  }

  get activeCount(): number {
    return this.watchers.size;
  }

  getActiveRuleIds(): string[] {
    return Array.from(this.watchers.keys());
  }
}
