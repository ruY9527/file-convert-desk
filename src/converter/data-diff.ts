/**
 * v4.9 阶段 2：结构化数据语义 Diff（JSON / YAML / CSV）。
 * 100% 离线、零新增依赖：忽略键顺序与空白差异，精确列出 added / removed / changed 路径。
 */
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import * as YAML from 'yaml';

export type DataDiffKind = 'added' | 'removed' | 'changed';

export interface DataDiffEntry {
  path: string;
  kind: DataDiffKind;
  before?: unknown;
  after?: unknown;
}

export interface DataDiffResult {
  leftPath: string;
  rightPath: string;
  addedCount: number;
  removedCount: number;
  changedCount: number;
  totalDiffs: number;
  entries: DataDiffEntry[];
}

function parseStructuredFile(filePath: string): unknown {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`找不到数据文件：${resolved}`);
  const ext = path.extname(resolved).toLowerCase();
  const raw = fs.readFileSync(resolved, 'utf-8');
  if (ext === '.json') return JSON.parse(raw);
  if (ext === '.yaml' || ext === '.yml') return YAML.parse(raw);
  if (ext === '.csv' || ext === '.tsv') {
    const wb = XLSX.read(Buffer.from(raw, 'utf-8'), { type: 'buffer' });
    const first = wb.SheetNames[0];
    return first ? XLSX.utils.sheet_to_json(wb.Sheets[first], { defval: '' }) : [];
  }
  throw new Error(`不支持的语义对比格式：${ext}`);
}

function walkDiff(left: unknown, right: unknown, currentPath: string, out: DataDiffEntry[], limit: number): void {
  if (out.length >= limit) return;
  if (Object.is(left, right)) return;

  const leftArr = Array.isArray(left);
  const rightArr = Array.isArray(right);
  if (leftArr && rightArr) {
    const maxLen = Math.max(left.length, right.length);
    for (let i = 0; i < maxLen; i += 1) {
      const p = `${currentPath}[${i}]`;
      if (i >= left.length) out.push({ path: p, kind: 'added', after: right[i] });
      else if (i >= right.length) out.push({ path: p, kind: 'removed', before: left[i] });
      else walkDiff(left[i], right[i], p, out, limit);
    }
    return;
  }

  const leftObj = left !== null && typeof left === 'object' && !leftArr;
  const rightObj = right !== null && typeof right === 'object' && !rightArr;
  if (leftObj && rightObj) {
    const lRec = left as Record<string, unknown>;
    const rRec = right as Record<string, unknown>;
    const keys = Array.from(new Set([...Object.keys(lRec), ...Object.keys(rRec)])).sort();
    for (const k of keys) {
      const p = currentPath ? `${currentPath}.${k}` : k;
      if (!(k in lRec)) out.push({ path: p, kind: 'added', after: rRec[k] });
      else if (!(k in rRec)) out.push({ path: p, kind: 'removed', before: lRec[k] });
      else walkDiff(lRec[k], rRec[k], p, out, limit);
    }
    return;
  }

  out.push({ path: currentPath || '$', kind: 'changed', before: left, after: right });
}

/** 语义级对比两个 JSON / YAML / CSV 文件（忽略键顺序与排版空白） */
export function diffStructuredFiles(leftPath: string, rightPath: string, maxEntries = 500): DataDiffResult {
  const left = parseStructuredFile(leftPath);
  const right = parseStructuredFile(rightPath);
  const entries: DataDiffEntry[] = [];
  walkDiff(left, right, '', entries, Math.max(1, maxEntries));
  return {
    leftPath: path.resolve(leftPath),
    rightPath: path.resolve(rightPath),
    addedCount: entries.filter(e => e.kind === 'added').length,
    removedCount: entries.filter(e => e.kind === 'removed').length,
    changedCount: entries.filter(e => e.kind === 'changed').length,
    totalDiffs: entries.length,
    entries
  };
}

/** 将语义 Diff 报告导出为 Markdown */
export function formatDataDiffMarkdown(result: DataDiffResult): string {
  const lines = [
    '# 结构化数据语义 Diff 报告',
    '',
    `- 新增：${result.addedCount} · 删除：${result.removedCount} · 变更：${result.changedCount}`,
    ''
  ];
  if (result.entries.length === 0) {
    lines.push('两份数据在语义上完全一致。');
    return lines.join('\n');
  }
  lines.push('| 类型 | 路径 | 变更前 | 变更后 |', '| --- | --- | --- | --- |');
  for (const e of result.entries) {
    const before = e.before === undefined ? '' : JSON.stringify(e.before);
    const after = e.after === undefined ? '' : JSON.stringify(e.after);
    lines.push(`| ${e.kind} | \`${e.path}\` | ${before} | ${after} |`);
  }
  return lines.join('\n');
}
