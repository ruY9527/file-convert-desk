/**
 * v5.1 阶段 1：表格分组汇总与统计报表（Table Summary）。
 * 100% 离线、零新增依赖：复用 xlsx，按指定分组列计算 count / sum / avg / min / max。
 */
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';

export interface GroupSummaryRow {
  groupKey: string;
  count: number;
  sum?: number;
  avg?: number;
  min?: number;
  max?: number;
}

export interface TableSummaryResult {
  filePath: string;
  groupBy: string;
  valueColumn?: string;
  totalRows: number;
  groups: GroupSummaryRow[];
}

/** 对 Excel/CSV/TSV 按分组列聚合 count / sum / avg / min / max */
export function summarizeTable(
  filePath: string,
  groupBy: string,
  valueColumn?: string
): TableSummaryResult {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`找不到表格文件：${resolved}`);
  const wb = XLSX.read(fs.readFileSync(resolved), { type: 'buffer' });
  const sheet = wb.SheetNames[0];
  if (!sheet) return { filePath: resolved, groupBy, valueColumn, totalRows: 0, groups: [] };

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheet], { defval: '' });
  const buckets = new Map<string, number[]>();
  const counts = new Map<string, number>();

  for (const row of rows) {
    const key = String(row[groupBy] ?? '').trim() || '(空)';
    counts.set(key, (counts.get(key) || 0) + 1);
    if (valueColumn) {
      const n = Number(String(row[valueColumn] ?? '').replace(/,/g, '').trim());
      if (Number.isFinite(n)) {
        const list = buckets.get(key) || [];
        list.push(n);
        buckets.set(key, list);
      }
    }
  }

  const groups: GroupSummaryRow[] = Array.from(counts.entries())
    .map(([groupKey, count]) => {
      const nums = buckets.get(groupKey);
      if (!valueColumn || !nums || nums.length === 0) return { groupKey, count };
      const sum = nums.reduce((a, b) => a + b, 0);
      return {
        groupKey,
        count,
        sum: Number(sum.toFixed(4)),
        avg: Number((sum / nums.length).toFixed(4)),
        min: Math.min(...nums),
        max: Math.max(...nums)
      };
    })
    .sort((a, b) => b.count - a.count);

  return {
    filePath: resolved,
    groupBy,
    valueColumn,
    totalRows: rows.length,
    groups
  };
}

/** 渲染分组汇总为 Markdown 表格 */
export function formatTableSummaryMarkdown(res: TableSummaryResult): string {
  const head = res.valueColumn
    ? `| ${res.groupBy} | count | sum | avg | min | max |`
    : `| ${res.groupBy} | count |`;
  const sep = res.valueColumn ? '| --- | ---: | ---: | ---: | ---: | ---: |' : '| --- | ---: |';
  const rows = res.groups.map(g => res.valueColumn
    ? `| ${g.groupKey} | ${g.count} | ${g.sum ?? ''} | ${g.avg ?? ''} | ${g.min ?? ''} | ${g.max ?? ''} |`
    : `| ${g.groupKey} | ${g.count} |`);
  return [`# 表格分组汇总：${path.basename(res.filePath)}`, '', `- 总行数：${res.totalRows}`, '', head, sep, ...rows].join('\n');
}

export type TableSummaryExportFormat = 'md' | 'csv' | 'xlsx';

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** v5.2：导出表格分组汇总为 Markdown / CSV（防公式注入）/ XLSX */
export function exportTableSummary(
  res: TableSummaryResult,
  outputPath: string,
  format: TableSummaryExportFormat
): string {
  const dst = path.resolve(outputPath);
  if (path.resolve(res.filePath) === dst) {
    throw new Error('输出路径不能与源表格相同，已拒绝覆盖');
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (format === 'md') {
    fs.writeFileSync(dst, formatTableSummaryMarkdown(res), 'utf-8');
    return dst;
  }
  const headers = res.valueColumn
    ? [res.groupBy, 'count', 'sum', 'avg', 'min', 'max']
    : [res.groupBy, 'count'];
  const rows = res.groups.map(g => (
    res.valueColumn
      ? [g.groupKey, g.count, g.sum ?? '', g.avg ?? '', g.min ?? '', g.max ?? '']
      : [g.groupKey, g.count]
  ));
  if (format === 'csv') {
    const csv = [headers, ...rows].map(r => r.map(escapeCsvCell).join(',')).join('\r\n');
    fs.writeFileSync(dst, `\uFEFF${csv}`, 'utf-8');
    return dst;
  }
  const aoa = [headers, ...rows];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, 'Summary');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  fs.writeFileSync(dst, buf);
  return dst;
}
