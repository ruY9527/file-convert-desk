import * as fs from 'fs';
import * as path from 'path';
import { SUPPORTED_EXTENSIONS as CONVERTER_EXTENSIONS } from '../converter';
import { FolderScanResult } from '../types';

/** 只扫描注册表中真正具备转换能力的输入格式 */
const CONVERTIBLE_EXTENSIONS = new Set(CONVERTER_EXTENSIONS);
export const SUPPORTED_EXTENSIONS = CONVERTER_EXTENSIONS;
export const MAX_SCAN_FILES = 500;

/** 跳过隐藏目录与常见系统/依赖目录，避免扫出大量无关文件 */
const IGNORED_DIR_NAMES = new Set([
  'node_modules', 'dist', 'release', 'coverage', '.git', '.svn', '.hg',
  'system volume information', '$recycle.bin', 'library', 'application data'
]);

function isSupportedFile(filePath: string): boolean {
  return CONVERTIBLE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/**
 * 递归扫描文件夹内的受支持文件。传入单个文件时按单文件处理，方便拖入场景复用。
 * 上限 500 个文件，超出后停止并标记 truncated。
 */
export function scanFolder(inputPath: string, maxFiles: number = MAX_SCAN_FILES): FolderScanResult {
  const result: FolderScanResult = { files: [], relativeDirs: [], ignoredCount: 0, truncated: false };
  let stats: fs.Stats;
  try {
    stats = fs.statSync(inputPath);
  } catch {
    result.ignoredCount = 1;
    return result;
  }

  if (stats.isFile()) {
    if (isSupportedFile(inputPath)) {
      result.files.push(inputPath);
      result.relativeDirs.push('');
    } else result.ignoredCount = 1;
    return result;
  }

  if (!stats.isDirectory()) {
    result.ignoredCount = 1;
    return result;
  }

  const root = path.resolve(inputPath);
  const stack: string[] = [inputPath];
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

    // 子目录先入栈，保证文件优先被收集
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      const lowerName = entry.name.toLowerCase();
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || IGNORED_DIR_NAMES.has(lowerName)) continue;
        stack.push(fullPath);
      } else if (entry.isFile()) {
        if (isSupportedFile(fullPath)) {
          result.files.push(fullPath);
          // 统一使用 / 分隔，跨平台一致，且天然不含前导 ..
          const relDir = path.dirname(path.relative(root, path.resolve(fullPath)))
            .split(path.sep).join('/');
          result.relativeDirs.push(relDir === '.' ? '' : relDir);
        } else result.ignoredCount += 1;

        if (result.files.length >= maxFiles) {
          result.truncated = true;
          break;
        }
      }
    }
  }

  return result;
}

export { resolvePreservedOutputDir } from '../converter/path-safety';
