/**
 * .zip 压缩包安全解压与直拖直转（v2.8 阶段 1）。
 * 硬性安全约束：防 Zip Slip 路径穿越、条目上限 200、解压总大小上限 500MB、
 * 跳过 __MACOSX/ 与隐藏文件、临时目录严格清理。
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileFormat } from '../types';
import { SUPPORTED_EXTENSIONS, detectFormat } from '../converter';

export const MAX_ZIP_ENTRIES = 200;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 500 * 1024 * 1024;
export const ZIP_TEMP_PREFIX = 'fcd-zip-';

export interface ZipEntryInfo {
  /** 压缩包内相对路径（统一 / 分隔） */
  entryName: string;
  /** 解压后的绝对路径 */
  absPath: string;
  name: string;
  format: FileFormat;
  size: number;
}

export interface ZipInspection {
  tempDir: string;
  files: ZipEntryInfo[];
  /** 跳过的 __MACOSX/、隐藏文件、目录条目数 */
  skippedCount: number;
  /** 已解压但不受支持的格式数量 */
  unsupportedCount: number;
  /** 是否因条目/体积上限而截断 */
  truncated: boolean;
  warnings: string[];
}

/** 纯函数：规范化压缩包条目名并校验不会越出 tempDir（防 Zip Slip） */
export function isSafeZipEntry(entryName: string, tempDir: string): boolean {
  if (!entryName || typeof entryName !== 'string') return false;
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return false;
  if (normalized.split('/').some(part => part === '..')) return false;
  const base = path.resolve(tempDir);
  const resolved = path.resolve(base, normalized);
  return resolved.startsWith(base + path.sep);
}

/** 纯函数：判断条目是否应跳过（目录、__MACOSX/、隐藏文件、AppleDouble） */
export function shouldSkipZipEntry(entryName: string, isDir: boolean): boolean {
  const normalized = entryName.replace(/\\/g, '/');
  if (isDir || normalized.endsWith('/')) return true;
  const parts = normalized.split('/');
  if (parts.some(part => part === '__MACOSX')) return true;
  const base = parts[parts.length - 1];
  if (!base) return true;
  if (base.startsWith('.') || base.startsWith('~$')) return true;
  return false;
}

/** 纯函数：是否为受支持的输入格式 */
export function isSupportedZipFile(entryName: string): boolean {
  const ext = path.extname(entryName).toLowerCase();
  return SUPPORTED_EXTENSIONS.includes(ext);
}

/** 创建独立临时目录，前缀固定便于退出前统一清理 */
export function createZipTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), ZIP_TEMP_PREFIX));
}

/** 安全清理临时目录：仅允许清理本服务创建的 fcd-zip-* 目录 */
export function cleanupZipTempDir(tempDir: string): void {
  if (!tempDir || typeof tempDir !== 'string') return;
  const base = path.basename(path.resolve(tempDir));
  if (!base.startsWith(ZIP_TEMP_PREFIX)) return;
  const parent = path.resolve(path.dirname(path.resolve(tempDir)));
  if (parent !== path.resolve(os.tmpdir())) return;
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch (error) {
    console.error('清理 zip 临时目录失败:', error);
  }
}

/**
 * 安全解压 .zip 到独立临时目录并返回受支持文件清单。
 * 超过条目上限或解压总大小上限时立即停止（不写出越界文件），交由调用方提示用户。
 */
export async function inspectZip(zipPath: string, tempDir: string): Promise<ZipInspection> {
  const JSZip = (await import('jszip')).default;
  const buffer = fs.readFileSync(zipPath);
  const zip = await JSZip.loadAsync(buffer);

  const entries = Object.values(zip.files);
  const result: ZipInspection = {
    tempDir,
    files: [],
    skippedCount: 0,
    unsupportedCount: 0,
    truncated: false,
    warnings: []
  };

  let writtenEntries = 0;
  let totalBytes = 0;
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of sorted) {
    if (writtenEntries >= MAX_ZIP_ENTRIES || totalBytes >= MAX_ZIP_UNCOMPRESSED_BYTES) {
      result.truncated = true;
      break;
    }
    // JSZip 会把 ../ 清洗进 entry.name，但保留原始名于 unsafeOriginalName；必须据此拦截
    const rawName = (entry as unknown as { unsafeOriginalName?: string }).unsafeOriginalName || entry.name;
    if (!isSafeZipEntry(rawName, tempDir)) {
      result.skippedCount += 1;
      result.warnings.push(`已拦截越界路径：${rawName}`);
      continue;
    }
    if (shouldSkipZipEntry(rawName, entry.dir)) {
      result.skippedCount += 1;
      continue;
    }
    if (!isSupportedZipFile(rawName)) {
      result.unsupportedCount += 1;
      continue;
    }

    const content = await entry.async('nodebuffer');
    if (totalBytes + content.length > MAX_ZIP_UNCOMPRESSED_BYTES) {
      result.truncated = true;
      break;
    }
    const absPath = path.resolve(tempDir, rawName.replace(/\\/g, '/'));
    if (!absPath.startsWith(path.resolve(tempDir) + path.sep)) {
      result.warnings.push(`已拦截越界路径：${rawName}`);
      continue;
    }
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content);
    writtenEntries += 1;
    totalBytes += content.length;
    result.files.push({
      entryName: rawName.replace(/\\/g, '/'),
      absPath,
      name: path.basename(rawName),
      format: detectFormat(absPath),
      size: content.length
    });
  }

  if (result.truncated) {
    result.warnings.push(`压缩包超出安全上限（最多 ${MAX_ZIP_ENTRIES} 个条目或 ${MAX_ZIP_UNCOMPRESSED_BYTES / 1024 / 1024}MB），仅处理前 ${result.files.length} 个受支持文件`);
  }
  return result;
}
