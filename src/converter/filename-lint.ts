/**
 * v5.1 阶段 2：跨平台文件名规范体检器（Filename Lint）。
 * 100% 离线、零新增依赖：扫描目录检出非法字符、Windows 保留名、路径超长、尾随空格/句点、大小写冲突。
 */
import * as fs from 'fs';
import * as path from 'path';

export interface FilenameLintIssue {
  filePath: string;
  fileName: string;
  code: 'illegal-char' | 'reserved-name' | 'trailing-space-dot' | 'path-too-long' | 'case-conflict';
  message: string;
  suggestedName?: string;
}

export interface FilenameLintResult {
  rootDir: string;
  scannedCount: number;
  issueCount: number;
  issues: FilenameLintIssue[];
}

const ILLEGAL_RE = /[<>:"/\\|?*\x00-\x1f]/;
const RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

/** 检查单个文件名是否符合跨平台规范 */
export function lintSingleFilename(fileName: string, fullPath = fileName): FilenameLintIssue[] {
  const issues: FilenameLintIssue[] = [];
  if (ILLEGAL_RE.test(fileName)) {
    issues.push({
      filePath: fullPath,
      fileName,
      code: 'illegal-char',
      message: '包含跨平台非法字符（<>:"/\\|?*）',
      suggestedName: fileName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    });
  }
  const stem = path.basename(fileName, path.extname(fileName)).toUpperCase();
  if (RESERVED_NAMES.has(stem)) {
    issues.push({
      filePath: fullPath,
      fileName,
      code: 'reserved-name',
      message: `命中 Windows 系统保留名：${stem}`,
      suggestedName: `_${fileName}`
    });
  }
  if (/[\s.]$/.test(fileName)) {
    issues.push({
      filePath: fullPath,
      fileName,
      code: 'trailing-space-dot',
      message: '文件名末尾包含空格或句点，Windows 可能无法正常访问',
      suggestedName: fileName.replace(/[\s.]+$/, '')
    });
  }
  if (fullPath.length > 240) {
    issues.push({
      filePath: fullPath,
      fileName,
      code: 'path-too-long',
      message: `完整路径长度 ${fullPath.length} 超过 240 字符`
    });
  }
  return issues;
}

/** 扫描目录检查所有文件/子目录命名规范与大小写冲突 */
export function lintDirectoryFilenames(rootDir: string, maxEntries = 2000): FilenameLintResult {
  const root = path.resolve(rootDir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`找不到有效目录：${root}`);
  }
  const issues: FilenameLintIssue[] = [];
  let scannedCount = 0;

  const walk = (dir: string) => {
    if (scannedCount >= maxEntries) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.name !== '.git' && e.name !== 'node_modules');
    const seenLower = new Map<string, string>();
    for (const entry of entries) {
      if (scannedCount >= maxEntries) break;
      scannedCount += 1;
      const full = path.join(dir, entry.name);
      issues.push(...lintSingleFilename(entry.name, full));
      const low = entry.name.toLowerCase();
      if (seenLower.has(low) && seenLower.get(low) !== entry.name) {
        issues.push({
          filePath: full,
          fileName: entry.name,
          code: 'case-conflict',
          message: `与同目录 "${seenLower.get(low)}" 存在大小写重名冲突（Windows/macOS 不区分大小写）`
        });
      } else {
        seenLower.set(low, entry.name);
      }
      if (entry.isDirectory()) walk(full);
    }
  };

  walk(root);
  return { rootDir: root, scannedCount, issueCount: issues.length, issues };
}
