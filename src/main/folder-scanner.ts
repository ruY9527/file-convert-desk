import * as fs from 'fs';
import * as path from 'path';
import { detectFormat } from '../converter';
import { FolderScanResult } from '../types';

export const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', '.md', '.markdown', '.html', '.htm', '.txt'];
export const MAX_SCAN_FILES = 500;

/** 跳过隐藏目录与常见系统/依赖目录，避免扫出大量无关文件 */
const IGNORED_DIR_NAMES = new Set([
  'node_modules', 'dist', 'release', 'coverage', '.git', '.svn', '.hg',
  'system volume information', '$recycle.bin', 'library', 'application data'
]);

function isSupportedFile(filePath: string): boolean {
  if (!SUPPORTED_EXTENSIONS.includes(path.extname(filePath).toLowerCase())) return false;
  try {
    detectFormat(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * 递归扫描文件夹内的受支持文件。传入单个文件时按单文件处理，方便拖入场景复用。
 * 上限 500 个文件，超出后停止并标记 truncated。
 */
export function scanFolder(inputPath: string, maxFiles: number = MAX_SCAN_FILES): FolderScanResult {
  const result: FolderScanResult = { files: [], ignoredCount: 0, truncated: false };
  let stats: fs.Stats;
  try {
    stats = fs.statSync(inputPath);
  } catch {
    result.ignoredCount = 1;
    return result;
  }

  if (stats.isFile()) {
    if (isSupportedFile(inputPath)) result.files.push(inputPath);
    else result.ignoredCount = 1;
    return result;
  }

  if (!stats.isDirectory()) {
    result.ignoredCount = 1;
    return result;
  }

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
        if (isSupportedFile(fullPath)) result.files.push(fullPath);
        else result.ignoredCount += 1;

        if (result.files.length >= maxFiles) {
          result.truncated = true;
          break;
        }
      }
    }
  }

  return result;
}
