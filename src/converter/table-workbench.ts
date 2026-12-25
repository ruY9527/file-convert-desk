/**
 * v3.6 阶段 2：离线表格数据工坊（Excel / CSV / TSV / JSON）。
 * 100% 离线、零新增依赖：复用 xlsx / chardet / iconv-lite / jszip。
 * 支持多表合并（纵向对齐 / 多 Sheet）、按列值或固定行数拆分（上限 500 文件）、去重清洗、列重排、
 * UTF-8 BOM 编码统一与可选 CSV 公式注入防护。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { readTextWithEncoding } from './text-encoding';
import { assertInsideDir, sanitizeFileName } from './mail-merge';
import { escapeFormulaCell } from './pdf-form';

export type TableExportFormat = 'xlsx' | 'csv-utf8-bom' | 'csv-utf8' | 'tsv' | 'json';

export interface TableInspectResult {
  filePath: string;
  sheets: string[];
  sheetName: string;
  columns: string[];
  rowCount: number;
  sampleRows: Record<string, string>[];
}

export interface TableMergeOptions {
  inputPaths: string[];
  mode: 'vertical' | 'multi-sheet';
  outputPath: string;
  format?: TableExportFormat;
  includeSourceColumn?: boolean;
  escapeFormulaInjection?: boolean;
}

export interface TableMergeResult {
  outputPath: string;
  mode: 'vertical' | 'multi-sheet';
  fileCount: number;
  totalRows: number;
  columns: string[];
  sheetNames?: string[];
}

export interface TableSplitOptions {
  inputPath: string;
  sheetName?: string;
  mode: 'by-column' | 'by-rows';
  columnName?: string;
  rowsPerFile?: number;
  outputDir: string;
  format?: TableExportFormat;
  packAsZip?: boolean;
  escapeFormulaInjection?: boolean;
}

export interface TableSplitResult {
  outputDir: string;
  outputs: string[];
  zipPath?: string;
  fileCount: number;
  totalRows: number;
}

export interface TableCleanOptions {
  inputPath: string;
  sheetName?: string;
  outputPath: string;
  format: TableExportFormat;
  dedupeColumns?: string[];
  dedupeKeep?: 'first' | 'last';
  removeEmptyRows?: boolean;
  trimWhitespace?: boolean;
  selectedColumns?: string[];
  escapeFormulaInjection?: boolean;
}

export interface TableCleanResult {
  outputPath: string;
  inputRows: number;
  outputRows: number;
  removedDuplicates: number;
  removedEmptyRows: number;
  columns: string[];
}

export const MAX_TABLE_SPLIT_FILES = 500;

interface LoadedTable {
  sheets: string[];
  sheetName: string;
  columns: string[];
  rows: Record<string, string>[];
}

function cellStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val);
}

function aoaToRecords(aoa: unknown[][]): { columns: string[]; rows: Record<string, string>[] } {
  if (aoa.length === 0) return { columns: [], rows: [] };
  const headerRow = aoa[0] || [];
  const columns: string[] = [];
  const colIndexes: number[] = [];
  headerRow.forEach((raw, idx) => {
    const base = cellStr(raw).trim() || `Column_${idx + 1}`;
    let name = base;
    let seq = 2;
    while (columns.includes(name)) {
      name = `${base}_${seq}`;
      seq += 1;
    }
    columns.push(name);
    colIndexes.push(idx);
  });

  const rows: Record<string, string>[] = [];
  for (let r = 1; r < aoa.length; r += 1) {
    const rawRow = aoa[r] || [];
    const rec: Record<string, string> = {};
    columns.forEach((col, i) => {
      rec[col] = cellStr(rawRow[colIndexes[i]]);
    });
    rows.push(rec);
  }
  return { columns, rows };
}

function parseDelimited(text: string, delimiter: ',' | '\t'): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

async function loadTableFile(filePath: string, sheetName?: string): Promise<LoadedTable> {
  const target = (filePath || '').trim();
  if (!target || !fs.existsSync(target)) {
    throw new UserFacingError(`找不到表格文件：${target || '(空)'}`);
  }
  const ext = path.extname(target).toLowerCase();

  if (ext === '.json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readTextWithEncoding(target).replace(/^\uFEFF/, ''));
    } catch {
      throw new UserFacingError('JSON 文件格式不正确');
    }
    const list = Array.isArray(parsed)
      ? parsed
      : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { rows?: unknown }).rows)
        ? (parsed as { rows: unknown[] }).rows : null);
    if (!list) throw new UserFacingError('JSON 表格需为对象数组');
    const columns: string[] = [];
    const colSet = new Set<string>();
    const rows: Record<string, string>[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec: Record<string, string> = {};
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        if (!colSet.has(k)) {
          colSet.add(k);
          columns.push(k);
        }
        rec[k] = typeof v === 'object' && v !== null ? JSON.stringify(v) : cellStr(v);
      }
      rows.push(rec);
    }
    const normalized = rows.map(r => {
      const out: Record<string, string> = {};
      for (const col of columns) out[col] = r[col] ?? '';
      return out;
    });
    return { sheets: ['JSON'], sheetName: 'JSON', columns, rows: normalized };
  }

  if (ext === '.tsv' || ext === '.csv') {
    const text = readTextWithEncoding(target);
    const delimiter: ',' | '\t' = ext === '.tsv' ? '\t' : ',';
    const aoa = parseDelimited(text, delimiter);
    const { columns, rows } = aoaToRecords(aoa);
    return { sheets: ['Sheet1'], sheetName: 'Sheet1', columns, rows };
  }

  if (ext === '.xlsx' || ext === '.xlsm' || ext === '.ods') {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(fs.readFileSync(target), { type: 'buffer' });
    const sheets = wb.SheetNames;
    if (sheets.length === 0) throw new UserFacingError('工作簿不包含任何工作表');
    const chosen = sheetName && sheets.includes(sheetName) ? sheetName : sheets[0];
    const ws = wb.Sheets[chosen];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false, blankrows: true }) as unknown[][];
    const { columns, rows } = aoaToRecords(aoa);
    return { sheets, sheetName: chosen, columns, rows };
  }

  throw new UserFacingError(`不支持的表格格式：${ext || '(无扩展名)'}，支持 .xlsx / .csv / .tsv / .json`);
}

function formatDelimitedCell(value: string, delimiter: ',' | '\t', escapeFormula: boolean): string {
  const safe = escapeFormula ? escapeFormulaCell(value) : value;
  if (delimiter === '\t') {
    return safe.replace(/\r?\n/g, ' ').replace(/\t/g, ' ');
  }
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function extForTableFormat(format: TableExportFormat): string {
  if (format === 'xlsx') return 'xlsx';
  if (format === 'tsv') return 'tsv';
  if (format === 'json') return 'json';
  return 'csv';
}

async function writeTableFile(
  outputPath: string,
  columns: string[],
  rows: Record<string, string>[],
  format: TableExportFormat,
  escapeFormula: boolean
): Promise<void> {
  const full = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });

  if (format === 'json') {
    fs.writeFileSync(full, JSON.stringify(rows, null, 2), 'utf-8');
    return;
  }

  if (format === 'csv-utf8-bom' || format === 'csv-utf8' || format === 'tsv') {
    const delim: ',' | '\t' = format === 'tsv' ? '\t' : ',';
    const lines = [
      columns.map(c => formatDelimitedCell(c, delim, escapeFormula)).join(delim),
      ...rows.map(r => columns.map(c => formatDelimitedCell(r[c] ?? '', delim, escapeFormula)).join(delim))
    ];
    const prefix = format === 'csv-utf8-bom' ? '\uFEFF' : '';
    fs.writeFileSync(full, `${prefix}${lines.join('\r\n')}`, 'utf-8');
    return;
  }

  const XLSX = await import('xlsx');
  const aoa: string[][] = [
    columns,
    ...rows.map(r => columns.map(c => (escapeFormula ? escapeFormulaCell(r[c] ?? '') : (r[c] ?? ''))))
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  fs.writeFileSync(full, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned = (raw || 'Sheet').replace(/[\\/?*[\]:]/g, '_').trim().slice(0, 28) || 'Sheet';
  let candidate = cleaned;
  let seq = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${cleaned.slice(0, 25)}_${seq}`;
    seq += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/** 预览表格结构：工作表名、列头、行数与前 5 行样本 */
export async function inspectTable(inputPath: string, sheetName?: string): Promise<TableInspectResult> {
  const loaded = await loadTableFile(inputPath, sheetName);
  return {
    filePath: path.resolve(inputPath),
    sheets: loaded.sheets,
    sheetName: loaded.sheetName,
    columns: loaded.columns,
    rowCount: loaded.rows.length,
    sampleRows: loaded.rows.slice(0, 5)
  };
}

/** 多表合并：支持纵向列头并集对齐，或合并为单工作簿多 Sheet */
export async function mergeTables(options: TableMergeOptions): Promise<TableMergeResult> {
  if (!Array.isArray(options.inputPaths) || options.inputPaths.length < 2) {
    throw new UserFacingError('请至少选择 2 个表格文件进行合并');
  }
  const outputPath = path.resolve((options.outputPath || '').trim());
  if (!options.outputPath || !options.outputPath.trim()) {
    throw new UserFacingError('请指定合并后的输出路径');
  }

  const escapeFormula = options.escapeFormulaInjection === true;

  if (options.mode === 'multi-sheet') {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const usedSheets = new Set<string>();
    const sheetNames: string[] = [];
    const allCols = new Set<string>();
    let totalRows = 0;

    for (const file of options.inputPaths) {
      const loaded = await loadTableFile(file);
      loaded.columns.forEach(c => allCols.add(c));
      totalRows += loaded.rows.length;
      const sName = sanitizeSheetName(path.basename(file, path.extname(file)), usedSheets);
      sheetNames.push(sName);
      const aoa: string[][] = [
        loaded.columns,
        ...loaded.rows.map(r => loaded.columns.map(c => (escapeFormula ? escapeFormulaCell(r[c] ?? '') : (r[c] ?? ''))))
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sName);
    }

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
    return {
      outputPath,
      mode: 'multi-sheet',
      fileCount: options.inputPaths.length,
      totalRows,
      columns: Array.from(allCols),
      sheetNames
    };
  }

  // vertical 模式：按列头并集纵向合并
  const columns: string[] = options.includeSourceColumn ? ['_source_file'] : [];
  const colSet = new Set<string>(columns);
  const mergedRows: Record<string, string>[] = [];

  for (const file of options.inputPaths) {
    const loaded = await loadTableFile(file);
    for (const col of loaded.columns) {
      if (!colSet.has(col)) {
        colSet.add(col);
        columns.push(col);
      }
    }
    const baseName = path.basename(file);
    for (const row of loaded.rows) {
      const rec: Record<string, string> = options.includeSourceColumn ? { _source_file: baseName } : {};
      for (const col of loaded.columns) rec[col] = row[col] ?? '';
      mergedRows.push(rec);
    }
  }

  const normalized = mergedRows.map(r => {
    const out: Record<string, string> = {};
    for (const col of columns) out[col] = r[col] ?? '';
    return out;
  });

  const format = options.format || (outputPath.toLowerCase().endsWith('.csv') ? 'csv-utf8-bom' : 'xlsx');
  await writeTableFile(outputPath, columns, normalized, format, escapeFormula);
  return {
    outputPath,
    mode: 'vertical',
    fileCount: options.inputPaths.length,
    totalRows: normalized.length,
    columns
  };
}

/** 大表拆分：按指定列值或按固定行数切分（保留表头，上限 500 个输出文件） */
export async function splitTable(options: TableSplitOptions): Promise<TableSplitResult> {
  const outputDir = path.resolve((options.outputDir || '').trim());
  if (!options.outputDir || !options.outputDir.trim()) {
    throw new UserFacingError('请指定拆分输出目录');
  }
  const loaded = await loadTableFile(options.inputPath, options.sheetName);
  if (loaded.rows.length === 0) {
    throw new UserFacingError('数据表没有可拆分的数据行');
  }

  const format: TableExportFormat = options.format || 'xlsx';
  const ext = extForTableFormat(format);
  const escapeFormula = options.escapeFormulaInjection === true;
  const groups: { name: string; rows: Record<string, string>[] }[] = [];

  if (options.mode === 'by-column') {
    const col = (options.columnName || '').trim();
    if (!col || !loaded.columns.includes(col)) {
      throw new UserFacingError(`找不到用于拆分的列：${col || '(未指定)'}`);
    }
    const map = new Map<string, Record<string, string>[]>();
    for (const row of loaded.rows) {
      const key = (row[col] ?? '').trim() || '未分类';
      const bucket = map.get(key);
      if (bucket) bucket.push(row);
      else map.set(key, [row]);
    }
    if (map.size > MAX_TABLE_SPLIT_FILES) {
      throw new UserFacingError(`按列值拆分将产生 ${map.size} 个文件，超过上限 ${MAX_TABLE_SPLIT_FILES}，建议改用「按固定行数拆分」`);
    }
    for (const [k, rows] of map.entries()) groups.push({ name: k, rows });
  } else {
    const chunkSize = Math.max(1, Math.floor(options.rowsPerFile || 5000));
    const totalChunks = Math.ceil(loaded.rows.length / chunkSize);
    if (totalChunks > MAX_TABLE_SPLIT_FILES) {
      throw new UserFacingError(`拆分文件数 ${totalChunks} 超过上限 ${MAX_TABLE_SPLIT_FILES}，请增大每份行数`);
    }
    const base = path.basename(options.inputPath, path.extname(options.inputPath));
    for (let i = 0; i < loaded.rows.length; i += chunkSize) {
      const partIdx = Math.floor(i / chunkSize) + 1;
      groups.push({ name: `${base}-part-${String(partIdx).padStart(3, '0')}`, rows: loaded.rows.slice(i, i + chunkSize) });
    }
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const outputs: string[] = [];
  const used = new Set<string>();

  for (const group of groups) {
    const safeBase = sanitizeFileName(group.name) || 'part';
    let filename = `${safeBase}.${ext}`;
    let seq = 2;
    while (used.has(filename.toLowerCase())) {
      filename = `${safeBase}_${seq}.${ext}`;
      seq += 1;
    }
    used.add(filename.toLowerCase());
    const outPath = path.join(outputDir, filename);
    assertInsideDir(outputDir, outPath);
    await writeTableFile(outPath, loaded.columns, group.rows, format, escapeFormula);
    outputs.push(outPath);
  }

  let zipPath: string | undefined;
  if (options.packAsZip && outputs.length > 0) {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    for (const file of outputs) zip.file(path.basename(file), fs.readFileSync(file));
    const zipName = `${sanitizeFileName(path.basename(options.inputPath, path.extname(options.inputPath))) || 'table'}-split.zip`;
    zipPath = path.join(outputDir, zipName);
    assertInsideDir(outputDir, zipPath);
    fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));
  }

  return {
    outputDir,
    outputs,
    zipPath,
    fileCount: outputs.length,
    totalRows: loaded.rows.length
  };
}

/** 表格清洗：去空行、去首尾空白、按列去重、列筛选重排与编码统一 */
export async function cleanTable(options: TableCleanOptions): Promise<TableCleanResult> {
  const outputPath = path.resolve((options.outputPath || '').trim());
  if (!options.outputPath || !options.outputPath.trim()) {
    throw new UserFacingError('请指定输出文件路径');
  }
  const loaded = await loadTableFile(options.inputPath, options.sheetName);
  const inputRows = loaded.rows.length;

  let working = loaded.rows.map(r => {
    const copy: Record<string, string> = {};
    for (const col of loaded.columns) {
      const val = r[col] ?? '';
      copy[col] = options.trimWhitespace ? val.trim() : val;
    }
    return copy;
  });

  let removedEmptyRows = 0;
  if (options.removeEmptyRows) {
    const filtered = working.filter(r => loaded.columns.some(c => (r[c] ?? '').trim() !== ''));
    removedEmptyRows = working.length - filtered.length;
    working = filtered;
  }

  let removedDuplicates = 0;
  const dedupeCols = (options.dedupeColumns || []).filter(c => loaded.columns.includes(c));
  if (dedupeCols.length > 0) {
    const keepLast = options.dedupeKeep === 'last';
    const seen = new Map<string, number>();
    const result: Record<string, string>[] = [];

    if (keepLast) {
      for (let i = 0; i < working.length; i += 1) {
        const key = JSON.stringify(dedupeCols.map(c => working[i][c] ?? ''));
        seen.set(key, i);
      }
      for (let i = 0; i < working.length; i += 1) {
        const key = JSON.stringify(dedupeCols.map(c => working[i][c] ?? ''));
        if (seen.get(key) === i) result.push(working[i]);
        else removedDuplicates += 1;
      }
    } else {
      for (const row of working) {
        const key = JSON.stringify(dedupeCols.map(c => row[c] ?? ''));
        if (seen.has(key)) {
          removedDuplicates += 1;
        } else {
          seen.set(key, 1);
          result.push(row);
        }
      }
    }
    working = result;
  }

  const finalColumns = options.selectedColumns && options.selectedColumns.length > 0
    ? options.selectedColumns.filter(c => loaded.columns.includes(c))
    : loaded.columns;
  if (finalColumns.length === 0) {
    throw new UserFacingError('至少需要保留一列');
  }

  const finalRows = working.map(r => {
    const out: Record<string, string> = {};
    for (const col of finalColumns) out[col] = r[col] ?? '';
    return out;
  });

  await writeTableFile(outputPath, finalColumns, finalRows, options.format, options.escapeFormulaInjection === true);
  return {
    outputPath,
    inputRows,
    outputRows: finalRows.length,
    removedDuplicates,
    removedEmptyRows,
    columns: finalColumns
  };
}
