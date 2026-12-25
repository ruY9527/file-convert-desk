/**
 * v4.8 阶段 3：表格字段画像与列级匿名化脱敏（Table Privacy）。
 * 100% 离线、零新增依赖：复用 xlsx + crypto + escapeFormulaCell，
 * 推断 CSV/TSV/XLSX/JSON 字段类型分布、空值率、唯一值，并支持按列掩码/哈希/删除脱敏。
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { escapeFormulaCell } from './pdf-form';

export type ColumnMaskStrategy = 'phone' | 'email' | 'mask' | 'sha256' | 'clear' | 'drop';

export interface ColumnProfile {
  name: string;
  totalRows: number;
  nullCount: number;
  nullRate: number;
  uniqueCount: number;
  inferredType: 'number' | 'boolean' | 'date' | 'string' | 'empty';
}

export interface TableProfileResult {
  filePath: string;
  rowCount: number;
  columns: ColumnProfile[];
}

export interface TableMaskOptions {
  inputPath: string;
  outputPath: string;
  rules: Record<string, ColumnMaskStrategy>;
  escapeFormulaInjection?: boolean;
}

export interface TableMaskResult {
  inputPath: string;
  outputPath: string;
  rowCount: number;
  appliedColumns: string[];
  droppedColumns: string[];
}

function readRowsFromFile(filePath: string): Record<string, unknown>[] {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`找不到表格文件：${resolved}`);
  const ext = path.extname(resolved).toLowerCase();
  if (ext === '.json') {
    const parsed = JSON.parse(fs.readFileSync(resolved, 'utf-8'));
    if (Array.isArray(parsed)) return parsed.map(r => (r && typeof r === 'object' ? r : { value: r }));
    throw new Error('JSON 表格必须为对象数组');
  }
  const wb = XLSX.read(fs.readFileSync(resolved), { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
}

function inferType(values: unknown[]): ColumnProfile['inferredType'] {
  const nonEmpty = values.filter(v => v !== null && v !== undefined && String(v).trim() !== '');
  if (nonEmpty.length === 0) return 'empty';
  let num = 0;
  let bool = 0;
  let date = 0;
  for (const v of nonEmpty) {
    const s = String(v).trim();
    if (/^(true|false)$/i.test(s)) bool += 1;
    else if (/^-?\d+(?:\.\d+)?$/.test(s)) num += 1;
    else if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)) date += 1;
  }
  const n = nonEmpty.length;
  if (num / n >= 0.8) return 'number';
  if (bool / n >= 0.8) return 'boolean';
  if (date / n >= 0.8) return 'date';
  return 'string';
}

/** 推断表格字段画像（类型、空值率、唯一值数） */
export function profileTable(filePath: string): TableProfileResult {
  const rows = readRowsFromFile(filePath);
  const colNames = Array.from(new Set(rows.flatMap(r => Object.keys(r))));
  const columns: ColumnProfile[] = colNames.map(name => {
    const values = rows.map(r => r[name]);
    const nullCount = values.filter(v => v === null || v === undefined || String(v).trim() === '').length;
    const uniqueCount = new Set(values.map(v => String(v ?? '').trim()).filter(Boolean)).size;
    return {
      name,
      totalRows: rows.length,
      nullCount,
      nullRate: rows.length === 0 ? 0 : Number((nullCount / rows.length).toFixed(4)),
      uniqueCount,
      inferredType: inferType(values)
    };
  });
  return { filePath: path.resolve(filePath), rowCount: rows.length, columns };
}

/** 对单个单元格应用匿名化脱敏策略 */
export function maskCellValue(value: unknown, strategy: ColumnMaskStrategy): string {
  const s = String(value ?? '');
  if (!s) return '';
  switch (strategy) {
    case 'phone': {
      const digits = s.replace(/\D/g, '');
      if (digits.length >= 7) return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
      return '***';
    }
    case 'email': {
      const at = s.indexOf('@');
      if (at > 0) return `${s[0]}***${s.slice(at)}`;
      return '***';
    }
    case 'mask': {
      if (s.length <= 1) return '*';
      if (s.length === 2) return `${s[0]}*`;
      return `${s[0]}${'*'.repeat(Math.min(6, s.length - 2))}${s[s.length - 1]}`;
    }
    case 'sha256':
      return crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
    case 'clear':
      return '';
    case 'drop':
      return '';
  }
}

/** 按列对表格执行脱敏匿名化并输出新文件（拒绝覆盖源文件，默认防公式注入） */
export function maskTableColumns(options: TableMaskOptions): TableMaskResult {
  const src = path.resolve(options.inputPath);
  const dst = path.resolve(options.outputPath);
  if (src === dst) throw new Error('输出路径不能与源文件相同，已拒绝覆盖原文件');

  const rows = readRowsFromFile(src);
  const escapeFormula = options.escapeFormulaInjection !== false;
  const droppedSet = new Set(
    Object.entries(options.rules)
      .filter(([, strat]) => strat === 'drop')
      .map(([col]) => col)
  );
  const appliedColumns = Object.entries(options.rules)
    .filter(([, strat]) => strat !== 'drop')
    .map(([col]) => col);

  const outRows = rows.map(row => {
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      if (droppedSet.has(k)) continue;
      const strategy = options.rules[k];
      const raw = strategy ? maskCellValue(v, strategy) : v;
      next[k] = typeof raw === 'string' && escapeFormula ? escapeFormulaCell(raw) : raw;
    }
    return next;
  });

  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const dstExt = path.extname(dst).toLowerCase();
  if (dstExt === '.json') {
    fs.writeFileSync(dst, JSON.stringify(outRows, null, 2), 'utf-8');
  } else {
    const ws = XLSX.utils.json_to_sheet(outRows);
    if (dstExt === '.csv') {
      fs.writeFileSync(dst, XLSX.utils.sheet_to_csv(ws), 'utf-8');
    } else if (dstExt === '.tsv') {
      fs.writeFileSync(dst, XLSX.utils.sheet_to_csv(ws, { FS: '\t' }), 'utf-8');
    } else {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      XLSX.writeFile(wb, dst);
    }
  }

  return {
    inputPath: src,
    outputPath: dst,
    rowCount: outRows.length,
    appliedColumns,
    droppedColumns: Array.from(droppedSet)
  };
}
