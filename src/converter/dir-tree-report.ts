/**
 * v4.9 阶段 3：目录树与档案盘点报告生成器（Dir Tree Report）。
 * 100% 离线、零新增依赖：生成 ASCII 目录树、扩展名分布统计与大文件 Top N 列表。
 */
import * as fs from 'fs';
import * as path from 'path';

export interface DirExtStat {
  ext: string;
  count: number;
  totalBytes: number;
  ratio: number;
}

export interface DirTreeReport {
  rootDir: string;
  generatedAt: string;
  totalFiles: number;
  totalDirs: number;
  totalBytes: number;
  asciiTree: string;
  byExtension: DirExtStat[];
  largestFiles: { path: string; sizeBytes: number }[];
}

export function generateDirTreeReport(
  rootDir: string,
  options?: { maxDepth?: number; maxEntries?: number; topN?: number }
): DirTreeReport {
  const root = path.resolve(rootDir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`找不到有效目录：${root}`);
  }
  const maxDepth = Math.max(1, Math.min(10, options?.maxDepth ?? 4));
  const maxEntries = Math.max(10, Math.min(5000, options?.maxEntries ?? 1000));
  const topN = Math.max(1, Math.min(50, options?.topN ?? 10));

  const lines: string[] = [path.basename(root) || root];
  const extMap = new Map<string, { count: number; totalBytes: number }>();
  const allFiles: { path: string; sizeBytes: number }[] = [];
  let totalDirs = 0;
  let totalFiles = 0;
  let totalBytes = 0;
  let visited = 0;

  const walk = (dir: string, prefix: string, depth: number) => {
    if (depth > maxDepth || visited >= maxEntries) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .filter(e => e.name !== '.git' && e.name !== 'node_modules')
      .sort((a, b) => a.name.localeCompare(b.name));

    entries.forEach((entry, idx) => {
      if (visited >= maxEntries) return;
      visited += 1;
      const isLast = idx === entries.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      const full = path.join(dir, entry.name);
      lines.push(`${prefix}${connector}${entry.name}`);

      if (entry.isDirectory()) {
        totalDirs += 1;
        walk(full, `${prefix}${isLast ? '    ' : '│   '}`, depth + 1);
      } else if (entry.isFile()) {
        const size = fs.statSync(full).size;
        totalFiles += 1;
        totalBytes += size;
        const ext = path.extname(entry.name).toLowerCase() || '(no-ext)';
        const prev = extMap.get(ext) || { count: 0, totalBytes: 0 };
        prev.count += 1;
        prev.totalBytes += size;
        extMap.set(ext, prev);
        allFiles.push({ path: path.relative(root, full), sizeBytes: size });
      }
    });
  };

  walk(root, '', 1);

  const byExtension: DirExtStat[] = Array.from(extMap.entries())
    .map(([ext, v]) => ({
      ext,
      count: v.count,
      totalBytes: v.totalBytes,
      ratio: totalBytes > 0 ? Number((v.totalBytes / totalBytes).toFixed(4)) : 0
    }))
    .sort((a, b) => b.totalBytes - a.totalBytes);

  const largestFiles = allFiles
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, topN);

  return {
    rootDir: root,
    generatedAt: new Date().toISOString(),
    totalFiles,
    totalDirs,
    totalBytes,
    asciiTree: lines.join('\n'),
    byExtension,
    largestFiles
  };
}

export function formatDirTreeMarkdown(report: DirTreeReport): string {
  return [
    `# 目录档案盘点报告`,
    '',
    `- 根目录：\`${report.rootDir}\``,
    `- 文件总数：${report.totalFiles} · 子目录：${report.totalDirs} · 总体积：${report.totalBytes} bytes`,
    '',
    '## 目录树',
    '```text',
    report.asciiTree,
    '```',
    '',
    '## 扩展名分布',
    '| 扩展名 | 文件数 | 体积 (B) | 占比 |',
    '| --- | ---: | ---: | ---: |',
    ...report.byExtension.map(e => `| ${e.ext} | ${e.count} | ${e.totalBytes} | ${(e.ratio * 100).toFixed(1)}% |`)
  ].join('\n');
}
