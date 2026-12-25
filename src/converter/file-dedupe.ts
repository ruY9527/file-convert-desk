/**
 * v3.7 阶段 2：离线 SHA-256 重复文件查重与存证。
 * 设计要点：
 * - 先按文件大小分桶，仅对「大小相同且数量 >= 2」的桶流式计算 SHA-256，避免对全目录做无谓哈希；
 * - 空文件（0 字节）不参与重复分组，避免误报；
 * - 导出 sha256sum 兼容清单与 CSV 报告；
 * - 安全铁律：本模块不执行任何硬删除（不调用任何删除类文件系统 API），清理交由调用方注入的回收站处理函数
 *   （Electron 层使用 shell.trashItem 移入系统回收站），并强制校验路径位于扫描目录内部。
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';

/** 单次扫描文件上限，超出后停止并标记 truncated */
export const MAX_DEDUPE_FILES = 5000;

const IGNORED_DIR_NAMES = new Set([
  'node_modules', 'dist', 'release', 'coverage', '.git', '.svn', '.hg',
  'system volume information', '$recycle.bin', 'library', 'application data'
]);
const IGNORED_FILE_NAMES = new Set(['thumbs.db', 'desktop.ini', '.ds_store']);

export interface DedupeScanOptions {
  /** 默认 true，递归子目录 */
  recursive?: boolean;
  /** 上限保护，默认 MAX_DEDUPE_FILES */
  maxFiles?: number;
}

export interface DedupeFileEntry {
  path: string;
  name: string;
  size: number;
  mtimeMs: number;
}

export interface DedupeScanResult {
  files: DedupeFileEntry[];
  ignoredCount: number;
  truncated: boolean;
}

export interface DuplicateFileInfo {
  path: string;
  name: string;
  size: number;
  mtimeMs: number;
}

export interface DuplicateGroup {
  hash: string;
  size: number;
  files: DuplicateFileInfo[];
  /** 该组除保留一份外可释放的字节数 */
  reclaimableBytes: number;
}

export interface DedupeReport {
  rootDir: string;
  scannedFiles: number;
  /** 大小相同且数量 >= 2、实际参与哈希的桶数量 */
  sizeBucketCount: number;
  /** 实际计算 SHA-256 的文件数量 */
  hashedFiles: number;
  duplicateGroups: DuplicateGroup[];
  /** 重复文件总数（含每组第一份） */
  duplicateFileCount: number;
  /** 每组保留一份后可释放的总字节数 */
  reclaimableBytes: number;
  ignoredCount: number;
  truncated: boolean;
  durationMs: number;
  scannedAt: string;
}

/** 人类可读字节数（与渲染层展示风格一致） */
export function formatDedupeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const digits = value >= 100 || idx === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[idx]}`;
}

/**
 * 扫描目录下用于查重的文件（忽略隐藏文件/目录、系统临时文件与常见依赖目录）。
 * 不跟随符号链接；不存在或非目录时抛出中文错误。
 */
export function scanDedupeFiles(rootDir: string, options: DedupeScanOptions = {}): DedupeScanResult {
  if (!rootDir || typeof rootDir !== 'string' || !rootDir.trim()) {
    throw new UserFacingError('请选择要扫描的文件夹');
  }
  const resolvedRoot = path.resolve(rootDir);
  let rootStat: fs.Stats;
  try {
    rootStat = fs.statSync(resolvedRoot);
  } catch {
    throw new UserFacingError(`找不到文件夹：${rootDir}`);
  }
  if (!rootStat.isDirectory()) {
    throw new UserFacingError('查重仅支持扫描文件夹，请选择目录');
  }
  const recursive = options.recursive !== false;
  const maxFiles = Number.isFinite(options.maxFiles) && (options.maxFiles as number) > 0
    ? Math.floor(options.maxFiles as number)
    : MAX_DEDUPE_FILES;

  const result: DedupeScanResult = { files: [], ignoredCount: 0, truncated: false };
  const stack: string[] = [resolvedRoot];
  while (stack.length > 0) {
    if (result.files.length >= maxFiles) {
      result.truncated = true;
      break;
    }
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      result.ignoredCount += 1;
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      const lowerName = entry.name.toLowerCase();
      if (entry.isDirectory()) {
        if (!recursive || entry.name.startsWith('.') || IGNORED_DIR_NAMES.has(lowerName)) continue;
        stack.push(fullPath);
        continue;
      }
      if (!entry.isFile()) {
        // 符号链接、设备文件等不参与查重
        result.ignoredCount += 1;
        continue;
      }
      if (entry.name.startsWith('.') || IGNORED_FILE_NAMES.has(lowerName)) {
        result.ignoredCount += 1;
        continue;
      }
      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        result.ignoredCount += 1;
        continue;
      }
      result.files.push({ path: fullPath, name: entry.name, size: stat.size, mtimeMs: stat.mtimeMs });
      if (result.files.length >= maxFiles) {
        result.truncated = true;
        break;
      }
    }
  }
  result.files.sort((a, b) => a.path.localeCompare(b.path));
  return result;
}

/** 流式计算文件 SHA-256（十六进制小写） */
export function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', error => reject(error));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * 两阶段查重：先按大小分桶，仅对大小相同且数量 >= 2 的桶流式计算 SHA-256，
 * 再按哈希在桶内分组，输出重复组与可释放字节数。
 */
export async function findDuplicateFiles(
  rootDir: string,
  options: DedupeScanOptions = {}
): Promise<DedupeReport> {
  const started = Date.now();
  const scan = scanDedupeFiles(rootDir, options);

  // 阶段一：按大小分桶（跳过 0 字节空文件）
  const sizeBuckets = new Map<number, DedupeFileEntry[]>();
  for (const file of scan.files) {
    if (file.size <= 0) continue;
    const bucket = sizeBuckets.get(file.size);
    if (bucket) bucket.push(file);
    else sizeBuckets.set(file.size, [file]);
  }

  const candidateBuckets = Array.from(sizeBuckets.values()).filter(bucket => bucket.length >= 2);
  const duplicateGroups: DuplicateGroup[] = [];
  let hashedFiles = 0;

  // 阶段二：仅对候选桶内的文件流式计算 SHA-256，桶内按哈希分组
  for (const bucket of candidateBuckets) {
    const byHash = new Map<string, DuplicateFileInfo[]>();
    for (const file of bucket) {
      let hash: string;
      try {
        hash = await computeFileSha256(file.path);
      } catch {
        // 单个文件读取失败（权限/被占用）不影响其余文件
        continue;
      }
      hashedFiles += 1;
      const info: DuplicateFileInfo = {
        path: file.path, name: file.name, size: file.size, mtimeMs: file.mtimeMs
      };
      const list = byHash.get(hash);
      if (list) list.push(info);
      else byHash.set(hash, [info]);
    }
    for (const [hash, files] of byHash) {
      if (files.length < 2) continue;
      files.sort((a, b) => a.path.localeCompare(b.path));
      const size = files[0].size;
      duplicateGroups.push({
        hash,
        size,
        files,
        reclaimableBytes: size * (files.length - 1)
      });
    }
  }

  duplicateGroups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes || a.hash.localeCompare(b.hash));

  const duplicateFileCount = duplicateGroups.reduce((sum, group) => sum + group.files.length, 0);
  const reclaimableBytes = duplicateGroups.reduce((sum, group) => sum + group.reclaimableBytes, 0);

  return {
    rootDir: path.resolve(rootDir),
    scannedFiles: scan.files.length,
    sizeBucketCount: candidateBuckets.length,
    hashedFiles,
    duplicateGroups,
    duplicateFileCount,
    reclaimableBytes,
    ignoredCount: scan.ignoredCount,
    truncated: scan.truncated,
    durationMs: Date.now() - started,
    scannedAt: new Date(started).toISOString()
  };
}

/** 生成 sha256sum 兼容清单（`<hash>  <path>` 每行一条，仅含重复组内文件） */
export function buildSha256Sums(report: DedupeReport): string {
  const lines: string[] = [];
  for (const group of report.duplicateGroups) {
    for (const file of group.files) {
      lines.push(`${group.hash}  ${file.path}`);
    }
  }
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 生成 CSV 查重报告（UTF-8 BOM 便于 Excel 识别中文） */
export function buildDedupeCsv(report: DedupeReport): string {
  const header = ['group', 'hash', 'sizeBytes', 'sizeHuman', 'fileName', 'filePath', 'modifiedAt'];
  const rows: string[] = [header.join(',')];
  report.duplicateGroups.forEach((group, index) => {
    for (const file of group.files) {
      rows.push([
        index + 1,
        group.hash,
        group.size,
        formatDedupeBytes(group.size),
        csvCell(file.name),
        csvCell(file.path),
        new Date(file.mtimeMs).toISOString()
      ].join(','));
    }
  });
  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

export interface DedupeExportOptions {
  sumsPath?: string;
  csvPath?: string;
}

/** 将 sha256sum 清单与/或 CSV 报告写入指定路径，返回实际写入的文件列表 */
export function exportDedupeReport(report: DedupeReport, options: DedupeExportOptions): string[] {
  if (!report || !Array.isArray(report.duplicateGroups)) {
    throw new UserFacingError('缺少查重结果，无法导出');
  }
  const written: string[] = [];
  if (options.sumsPath) {
    if (typeof options.sumsPath !== 'string' || !options.sumsPath.trim()) {
      throw new UserFacingError('缺少 sha256sum 导出路径');
    }
    const resolved = path.resolve(options.sumsPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, buildSha256Sums(report), 'utf-8');
    written.push(resolved);
  }
  if (options.csvPath) {
    if (typeof options.csvPath !== 'string' || !options.csvPath.trim()) {
      throw new UserFacingError('缺少 CSV 导出路径');
    }
    const resolved = path.resolve(options.csvPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, buildDedupeCsv(report), 'utf-8');
    written.push(resolved);
  }
  if (written.length === 0) throw new UserFacingError('请至少指定一个导出路径');
  return written;
}

/** 回收站处理函数（由主进程注入 shell.trashItem，测试可注入桩函数） */
export type TrashFileHandler = (filePath: string) => Promise<void>;

export interface TrashFilesResult {
  trashed: string[];
  skipped: Array<{ path: string; reason: string }>;
  failed: Array<{ path: string; error: string }>;
}

function isStrictlyInside(rootDir: string, targetPath: string): boolean {
  const rel = path.relative(rootDir, targetPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * 将用户显式勾选的重复文件移入系统回收站。
 * - 绝不执行硬删除，只调用注入的 trash 处理函数（主进程为 shell.trashItem）；
 * - 严格校验每个路径位于扫描目录内部、不是目录、真实存在，并可选校验白名单（allowedPaths）。
 */
export async function trashDuplicateFiles(
  paths: string[],
  options: { rootDir: string; trash: TrashFileHandler; allowedPaths?: string[]; now?: () => number }
): Promise<TrashFilesResult> {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少回收站参数');
  if (typeof options.trash !== 'function') throw new UserFacingError('缺少回收站处理函数');
  if (!options.rootDir || typeof options.rootDir !== 'string' || !options.rootDir.trim()) {
    throw new UserFacingError('缺少扫描目录');
  }
  const rootDir = path.resolve(options.rootDir);
  let rootStat: fs.Stats;
  try {
    rootStat = fs.statSync(rootDir);
  } catch {
    throw new UserFacingError(`找不到文件夹：${options.rootDir}`);
  }
  if (!rootStat.isDirectory()) throw new UserFacingError('扫描目录无效');

  const result: TrashFilesResult = { trashed: [], skipped: [], failed: [] };
  const allowed = Array.isArray(options.allowedPaths)
    ? new Set(options.allowedPaths.map(p => path.resolve(p)))
    : null;
  const seen = new Set<string>();

  for (const rawPath of Array.isArray(paths) ? paths : []) {
    if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) {
      result.skipped.push({ path: String(rawPath), reason: '路径为空' });
      continue;
    }
    const resolved = path.resolve(rawPath);
    const normKey = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(normKey)) continue;
    seen.add(normKey);

    if (!isStrictlyInside(rootDir, resolved)) {
      result.skipped.push({ path: rawPath, reason: '路径不在扫描目录内，已拒绝移入回收站' });
      continue;
    }
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(resolved);
    } catch {
      result.skipped.push({ path: rawPath, reason: '文件不存在或已被移动' });
      continue;
    }
    if (stat.isSymbolicLink()) {
      result.skipped.push({ path: rawPath, reason: '符号链接不会被移入回收站' });
      continue;
    }
    if (!stat.isFile()) {
      result.skipped.push({ path: rawPath, reason: '只能将文件移入回收站' });
      continue;
    }
    if (allowed && !allowed.has(resolved)) {
      result.skipped.push({ path: rawPath, reason: '该文件不在查重清单中，已拒绝移入回收站' });
      continue;
    }
    try {
      await options.trash(resolved);
      result.trashed.push(resolved);
    } catch (error) {
      result.failed.push({ path: resolved, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}
