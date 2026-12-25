/**
 * v3.5 阶段 2：离线模板批量生成（Mail Merge）。
 * 安全与能力边界：
 * - 仅支持 `{{field}}` 与 `{{field | default:"默认文本"}}` 纯变量替换，绝不执行 eval / 表达式 / 脚本；
 * - MD/HTML 模板生成 HTML/PDF/DOCX 时默认强制实体转义；DOCX 文本节点写入时做 XML 转义；
 * - DOCX 模板占位符被 Word 拆散在多个 `<w:t>` run 中时按段落合并定位再写回（保留样式）；
 * - 行字段渲染出的文件名经 sanitizeFileName 清洗 + assertInsideDir 校验，绝不允许路径穿越；
 * - 大写行数上限默认 1000，支持进度回调与中途取消；可选打包 .zip。
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { HtmlToPdfRenderer } from '../types';
import { UserFacingError } from './errors';
import { readTextWithEncoding } from './text-encoding';
import {
  extractParagraphTexts, paragraphRunsText, replaceInDocxXml, TextReplacement
} from './docx-runs';
import { MarkdownConverter } from './markdown-converter';
import { HTMLConverter } from './html-converter';

export type MailMergeTargetFormat = 'pdf' | 'docx' | 'html' | 'md';

export interface MailMergeFieldReport {
  templateFields: string[];
  dataColumns: string[];
  matched: string[];
  missingInData: string[];
  unusedColumns: string[];
}

export interface MailMergeOptions {
  templatePath: string;
  dataPath: string;
  sheetName?: string;
  rowRange?: string;
  targetFormat: MailMergeTargetFormat;
  outputDir: string;
  nameTemplate?: string;
  packAsZip?: boolean;
  maxRows?: number;
  onProgress?: (info: { current: number; total: number; percent: number }) => void;
  isCancelled?: () => boolean;
  /** 可选：PDF 渲染器（桌面端由主进程注入；纯 Node CLI 无渲染器时导出 PDF 会友好报错） */
  htmlToPdf?: HtmlToPdfRenderer;
}

export interface MailMergeResult {
  outputDir: string;
  outputs: string[];
  zipPath?: string;
  generated: number;
  totalRows: number;
  truncated: boolean;
  cancelled: boolean;
  report: MailMergeFieldReport;
}

export const DEFAULT_MAX_MAIL_MERGE_ROWS = 1000;
export const MAIL_MERGE_TARGET_FORMATS: MailMergeTargetFormat[] = ['pdf', 'docx', 'html', 'md'];
export const MAIL_MERGE_NAME_TEMPLATE = 'row-{{index}}';

const TEMPLATE_PLACEHOLDER_RE = /\{\{\s*([A-Za-z0-9_\u4e00-\u9fff][A-Za-z0-9_ .\-\u4e00-\u9fff]*?)\s*(?:\|\s*default\s*:\s*"((?:[^"\\]|\\.)*)"\s*)?\}\}/g;
const DOCX_TEXT_PART_RE = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

type EscapeMode = 'html' | 'xml' | 'none';

function escapeByMode(text: string, mode: EscapeMode): string {
  if (mode === 'none') return text;
  const base = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return mode === 'html' ? base.replace(/"/g, '&quot;').replace(/'/g, '&#39;') : base;
}

function unescapeDefault(raw: string): string {
  return raw.replace(/\\(["\\])/g, '$1');
}

function findPlaceholders(text: string): { start: number; end: number; field: string; defaultValue?: string }[] {
  const list: { start: number; end: number; field: string; defaultValue?: string }[] = [];
  TEMPLATE_PLACEHOLDER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TEMPLATE_PLACEHOLDER_RE.exec(text || '')) !== null) {
    list.push({
      start: match.index,
      end: match.index + match[0].length,
      field: match[1].trim(),
      defaultValue: match[2] !== undefined ? unescapeDefault(match[2]) : undefined
    });
  }
  return list;
}

/** 抽取模板中的字段名（去重、保持出现顺序）；不支持表达式，非法花括号内容按普通文本忽略 */
export function extractTemplateFields(text: string): string[] {
  const seen = new Set<string>();
  const fields: string[] = [];
  for (const token of findPlaceholders(text)) {
    if (!seen.has(token.field)) {
      seen.add(token.field);
      fields.push(token.field);
    }
  }
  return fields;
}

/** 纯变量替换：`{{field}}` / `{{field | default:"..."}}`；缺失或空值回退默认值，绝不求值表达式 */
export function renderMailMergeText(
  template: string,
  values: Record<string, string>,
  options: { escape?: EscapeMode } = {}
): string {
  const mode = options.escape || 'none';
  return (template || '').replace(TEMPLATE_PLACEHOLDER_RE, (_whole, rawField: string, rawDefault?: string) => {
    const field = rawField.trim();
    const fallback = rawDefault !== undefined ? unescapeDefault(rawDefault) : undefined;
    const raw = Object.prototype.hasOwnProperty.call(values, field) ? values[field] : undefined;
    const value = raw === undefined || raw === null || raw === '' ? (fallback ?? '') : String(raw);
    return escapeByMode(value, mode);
  });
}

function placeholderReplacements(text: string, values: Record<string, string>): TextReplacement[] {
  return findPlaceholders(text).map(token => {
    const has = Object.prototype.hasOwnProperty.call(values, token.field);
    const raw = has ? values[token.field] : undefined;
    const value = raw === undefined || raw === null || raw === '' ? (token.defaultValue ?? '') : String(raw);
    return { start: token.start, end: token.end, value };
  });
}

/** 校验数据表列与模板字段：返回匹配/缺失/未使用报告 */
export function buildMailMergeReport(templateFields: string[], dataColumns: string[]): MailMergeFieldReport {
  const fields = Array.from(new Set(templateFields));
  const columns = Array.from(new Set(dataColumns));
  const columnSet = new Set(columns);
  const fieldSet = new Set(fields);
  return {
    templateFields: fields,
    dataColumns: columns,
    matched: fields.filter(f => columnSet.has(f)),
    missingInData: fields.filter(f => !columnSet.has(f)),
    unusedColumns: columns.filter(c => !fieldSet.has(c))
  };
}

/* ========== 数据源解析（XLSX / CSV / JSON） ========== */

export interface MailMergeDataTable {
  columns: string[];
  rows: Record<string, string>[];
  /** 行范围筛选后的总行数（未截断） */
  totalRows: number;
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  try { return JSON.stringify(value); } catch { return String(value); }
}

function aoaToTable(aoa: unknown[][]): MailMergeDataTable {
  const rows = aoa.filter(row => Array.isArray(row));
  if (rows.length === 0) throw new UserFacingError('数据表为空');
  const headerRow = rows[0];
  const columns: string[] = [];
  const colIndexes: number[] = [];
  headerRow.forEach((cell, index) => {
    const name = cellToString(cell);
    if (name && !columns.includes(name)) {
      columns.push(name);
      colIndexes.push(index);
    }
  });
  if (columns.length === 0) throw new UserFacingError('数据表第一行必须是字段名，不能为空');
  const dataRows: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const isBlank = row.every(cell => cellToString(cell) === '');
    if (isBlank) continue;
    const record: Record<string, string> = {};
    columns.forEach((column, i) => { record[column] = cellToString(row[colIndexes[i]]); });
    dataRows.push(record);
  }
  return { columns, rows: dataRows, totalRows: dataRows.length };
}

function parseRowIndexes(rowRange: string | undefined, totalRows: number): number[] {
  const all = Array.from({ length: totalRows }, (_, i) => i);
  const raw = (rowRange || '').trim();
  if (!raw) return all;
  if (totalRows === 0) throw new UserFacingError('数据表没有任何数据行');
  const selected = new Set<number>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const range = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start < 1 || end > totalRows || start > end) {
        throw new UserFacingError(`行范围 "${trimmed}" 超出 1-${totalRows} 或起止颠倒`);
      }
      for (let i = start; i <= end; i += 1) selected.add(i - 1);
    } else if (/^\d+$/.test(trimmed)) {
      const idx = Number(trimmed);
      if (idx < 1 || idx > totalRows) throw new UserFacingError(`行号 ${idx} 超出 1-${totalRows}`);
      selected.add(idx - 1);
    } else {
      throw new UserFacingError(`无法识别的行范围 "${trimmed}"，请使用 1-50 或 2,5 这样的格式`);
    }
  }
  if (selected.size === 0) throw new UserFacingError('没有选中任何数据行');
  return Array.from(selected).sort((a, b) => a - b);
}

/** 读取 XLSX / CSV / JSON 数据源为表格结构（支持 sheetName 与 rowRange） */
export async function loadMailMergeData(
  dataPath: string,
  options: { sheetName?: string; rowRange?: string } = {}
): Promise<MailMergeDataTable> {
  const file = (dataPath || '').trim();
  if (!file || !fs.existsSync(file)) throw new UserFacingError(`找不到数据文件：${file || '(空)'}`);
  const ext = path.extname(file).toLowerCase();
  let table: MailMergeDataTable;
  if (ext === '.csv') {
    const XLSX = await import('xlsx');
    const text = readTextWithEncoding(file).replace(/^\uFEFF/, '');
    const workbook = XLSX.read(text, { type: 'string' });
    const sheetName = options.sheetName || workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) throw new UserFacingError(`找不到工作表：${sheetName}`);
    const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, blankrows: false }) as unknown[][];
    table = aoaToTable(aoa);
  } else if (ext === '.xlsx' || ext === '.xlsm') {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(fs.readFileSync(file), { type: 'buffer' });
    const sheetName = options.sheetName || workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) throw new UserFacingError(`找不到工作表：${sheetName}`);
    const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, blankrows: false }) as unknown[][];
    table = aoaToTable(aoa);
  } else if (ext === '.json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readTextWithEncoding(file).replace(/^\uFEFF/, ''));
    } catch {
      throw new UserFacingError('JSON 数据文件格式不正确，无法解析');
    }
    const rawRows = Array.isArray(parsed)
      ? parsed
      : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { rows?: unknown }).rows)
        ? (parsed as { rows: unknown[] }).rows : null);
    if (!rawRows) throw new UserFacingError('JSON 数据文件需为对象数组或 { rows: [...] }');
    const columns: string[] = [];
    for (const item of rawRows) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      for (const key of Object.keys(item as Record<string, unknown>)) {
        const name = key.trim();
        if (name && !columns.includes(name)) columns.push(name);
      }
    }
    if (columns.length === 0) throw new UserFacingError('JSON 数据文件没有可用字段');
    const rows: Record<string, string>[] = [];
    for (const item of rawRows) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const src = item as Record<string, unknown>;
      const record: Record<string, string> = {};
      let nonEmpty = false;
      for (const column of columns) {
        const value = cellToString(src[column]);
        if (value !== '') nonEmpty = true;
        record[column] = value;
      }
      if (nonEmpty) rows.push(record);
    }
    table = { columns, rows, totalRows: rows.length };
  } else {
    throw new UserFacingError('数据表仅支持 .xlsx / .csv / .json 文件');
  }

  const indexes = parseRowIndexes(options.rowRange, table.totalRows);
  const rows = indexes.map(i => table.rows[i]);
  return { columns: table.columns, rows, totalRows: rows.length };
}

/* ========== 模板读取 ========== */

type TemplateKind = 'docx' | 'md' | 'html';

interface LoadedTemplate {
  kind: TemplateKind;
  fields: string[];
  text?: string;
  docxBuffer?: Buffer;
}

function templateKindOf(templatePath: string): TemplateKind {
  const ext = path.extname(templatePath).toLowerCase();
  if (ext === '.docx') return 'docx';
  if (ext === '.md' || ext === '.markdown') return 'md';
  if (ext === '.html' || ext === '.htm') return 'html';
  throw new UserFacingError('模板仅支持 .docx / .md / .html 文件');
}

async function extractDocxTemplateFields(buffer: Buffer): Promise<string[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const fields: string[] = [];
  const names = Object.keys(zip.files).filter(name => DOCX_TEXT_PART_RE.test(name)).sort();
  for (const name of names) {
    const entry = zip.file(name);
    if (!entry) continue;
    const xml = await entry.async('string');
    for (const paragraphText of extractParagraphTexts(xml)) {
      for (const field of extractTemplateFields(paragraphText)) {
        if (!fields.includes(field)) fields.push(field);
      }
    }
  }
  return fields;
}

async function loadTemplate(templatePath: string): Promise<LoadedTemplate> {
  const file = (templatePath || '').trim();
  if (!file || !fs.existsSync(file)) throw new UserFacingError(`找不到模板文件：${file || '(空)'}`);
  const kind = templateKindOf(file);
  if (kind === 'docx') {
    const buffer = fs.readFileSync(file);
    return { kind, fields: await extractDocxTemplateFields(buffer), docxBuffer: buffer };
  }
  const text = readTextWithEncoding(file);
  return { kind, fields: extractTemplateFields(text), text };
}

/** 分析模板与数据源匹配情况（用于 UI 实时提示缺失字段，不抛出缺失错误） */
export async function analyzeMailMerge(options: {
  templatePath: string;
  dataPath: string;
  sheetName?: string;
  rowRange?: string;
}): Promise<{ report: MailMergeFieldReport; totalRows: number; columns: string[]; rows: Record<string, string>[] }> {
  const template = await loadTemplate(options.templatePath);
  const table = await loadMailMergeData(options.dataPath, { sheetName: options.sheetName, rowRange: options.rowRange });
  const report = buildMailMergeReport(template.fields, table.columns);
  return { report, totalRows: table.totalRows, columns: table.columns, rows: table.rows };
}

/** 清洗为跨平台安全文件名：去控制字符、路径分隔符、非法字符与 .. 序列，非空回退 row */
export function sanitizeFileName(input: string): string {
  const cleaned = (input || '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .trim()
    .slice(0, 100);
  return cleaned || 'row';
}

/** 校验目标路径严格位于输出目录内部（阻断 .. 与绝对路径穿越） */
export function assertInsideDir(dir: string, target: string): string {
  const base = path.resolve(dir);
  const resolved = path.resolve(target);
  const rel = path.relative(base, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new UserFacingError('输出文件路径越出目标目录，已拒绝写入');
  }
  return resolved;
}

function nextAvailablePath(dir: string, base: string, ext: string): string {
  for (let n = 0; n < 10000; n += 1) {
    const name = n === 0 ? `${base}${ext}` : `${base}-${n + 1}${ext}`;
    const candidate = assertInsideDir(dir, path.join(dir, name));
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new UserFacingError('同名输出文件过多，无法生成新文件名');
}

async function fillDocxBuffer(templateBuffer: Buffer, values: Record<string, string>): Promise<Buffer> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(templateBuffer);
  const names = Object.keys(zip.files).filter(name => DOCX_TEXT_PART_RE.test(name)).sort();
  for (const name of names) {
    const entry = zip.file(name);
    if (!entry) continue;
    const xml = await entry.async('string');
    const result = replaceInDocxXml(xml, paragraphText => placeholderReplacements(paragraphText, values));
    if (result.applied > 0) zip.file(name, result.xml);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function docxPreviewText(templateBuffer: Buffer, values: Record<string, string>): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(templateBuffer);
  const entry = zip.file('word/document.xml');
  if (!entry) return '';
  const xml = await entry.async('string');
  const lines: string[] = [];
  const re = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    const text = paragraphRunsText(match[0]);
    lines.push(renderMailMergeText(text, values, { escape: 'none' }));
  }
  return lines.join('\n').trim();
}

function renderRowFileName(
  nameTemplate: string | undefined,
  row: Record<string, string>,
  index: number
): string {
  const values: Record<string, string> = { ...row, index: String(index) };
  const rendered = renderMailMergeText(nameTemplate && nameTemplate.trim() ? nameTemplate : MAIL_MERGE_NAME_TEMPLATE, values, { escape: 'none' });
  const cleaned = sanitizeFileName(rendered);
  return cleaned.replace(/\.(pdf|docx|html|md)$/i, '');
}

function outputTextPreview(template: LoadedTemplate, values: Record<string, string>, target: MailMergeTargetFormat): string {
  if (template.kind === 'md') {
    return renderMailMergeText(template.text || '', values, { escape: target === 'md' ? 'none' : 'html' });
  }
  if (template.kind === 'html') {
    return renderMailMergeText(template.text || '', values, { escape: 'html' });
  }
  return '';
}

/** 生成任意一行的实时预览（文件名 + 文本内容），用于 UI 行预览 */
export async function previewMailMergeRow(options: {
  templatePath: string;
  dataPath: string;
  sheetName?: string;
  rowRange?: string;
  rowIndex: number;
  nameTemplate?: string;
  targetFormat?: MailMergeTargetFormat;
}): Promise<{
  rowIndex: number;
  totalRows: number;
  row: Record<string, string>;
  fileName: string;
  preview: string;
  report: MailMergeFieldReport;
}> {
  const template = await loadTemplate(options.templatePath);
  const table = await loadMailMergeData(options.dataPath, { sheetName: options.sheetName, rowRange: options.rowRange });
  const report = buildMailMergeReport(template.fields, table.columns);
  if (report.missingInData.length > 0) {
    throw new UserFacingError(`模板字段在数据表中缺失：${report.missingInData.join('、')}`);
  }
  const total = table.rows.length;
  const index = Math.max(1, Math.min(total, Math.floor(Number(options.rowIndex) || 1)));
  const row = table.rows[index - 1];
  if (!row) throw new UserFacingError('数据表没有可预览的行');
  const fileName = renderRowFileName(options.nameTemplate, row, index);
  const preview = template.kind === 'docx'
    ? await docxPreviewText(template.docxBuffer!, row)
    : outputTextPreview(template, row, options.targetFormat || 'html');
  return { rowIndex: index, totalRows: total, row, fileName, preview, report };
}

async function produceRowFile(
  template: LoadedTemplate,
  row: Record<string, string>,
  index: number,
  targetFormat: MailMergeTargetFormat,
  outputDir: string,
  tempDir: string,
  options: MailMergeOptions
): Promise<string> {
  const baseName = renderRowFileName(options.nameTemplate, row, index);
  const outPath = nextAvailablePath(outputDir, baseName, `.${targetFormat}`);
  const convOptions = { targetFormat, conflictStrategy: 'overwrite-confirm' as const, allowOverwrite: true };

  if (template.kind === 'docx') {
    const filled = await fillDocxBuffer(template.docxBuffer!, row);
    if (targetFormat === 'docx') {
      fs.writeFileSync(outPath, filled);
      return outPath;
    }
    const tempDocx = path.join(tempDir, `row-${index}-${Math.random().toString(36).slice(2)}.docx`);
    fs.writeFileSync(tempDocx, filled);
    try {
      const { FileConverter } = await import('./index');
      const converter = new FileConverter(options.htmlToPdf);
      const result = await converter.convert(tempDocx, { ...convOptions, outputPath: outPath, outputDir });
      if (!result.success || !result.outputPath) {
        throw new UserFacingError(result.error || '模板渲染转换失败');
      }
      return result.outputPath;
    } finally {
      try { fs.unlinkSync(tempDocx); } catch { /* 忽略清理失败 */ }
    }
  }

  if (template.kind === 'md') {
    const escape: EscapeMode = targetFormat === 'md' ? 'none' : 'html';
    const rendered = renderMailMergeText(template.text || '', row, { escape });
    if (targetFormat === 'md') {
      fs.writeFileSync(outPath, Buffer.from(rendered, 'utf-8'));
      return outPath;
    }
    const md = new MarkdownConverter();
    if (targetFormat === 'html') {
      fs.writeFileSync(outPath, await md.toHTML(rendered, convOptions));
      return outPath;
    }
    if (targetFormat === 'docx') {
      fs.writeFileSync(outPath, await md.toDOCX(rendered, convOptions));
      return outPath;
    }
    if (!options.htmlToPdf) {
      throw new UserFacingError('当前环境不支持静默导出 PDF，请在桌面应用中使用邮件合并导出 PDF');
    }
    const html = (await md.toPDFHtml(rendered, convOptions)).toString('utf-8');
    fs.writeFileSync(outPath, await options.htmlToPdf(html, convOptions));
    return outPath;
  }

  const rendered = renderMailMergeText(template.text || '', row, { escape: 'html' });
  if (targetFormat === 'html') {
    fs.writeFileSync(outPath, Buffer.from(rendered, 'utf-8'));
    return outPath;
  }
  const htmlConv = new HTMLConverter();
  if (targetFormat === 'md') {
    fs.writeFileSync(outPath, await htmlConv.toMarkdown(rendered));
    return outPath;
  }
  if (targetFormat === 'docx') {
    fs.writeFileSync(outPath, await htmlConv.toDOCX(rendered, convOptions));
    return outPath;
  }
  if (!options.htmlToPdf) {
    throw new UserFacingError('当前环境不支持静默导出 PDF，请在桌面应用中使用邮件合并导出 PDF');
  }
  const html = (await htmlConv.toPDFHtml(rendered, convOptions)).toString('utf-8');
  fs.writeFileSync(outPath, await options.htmlToPdf(html, convOptions));
  return outPath;
}

/**
 * 批量执行邮件合并：模板 + 数据表 → 逐行生成 PDF/DOCX/HTML/MD，支持字段校验、命名模板、
 * 同名递增、可选 zip 打包、进度回调与中途取消。
 */
export async function runMailMerge(options: MailMergeOptions): Promise<MailMergeResult> {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少邮件合并参数');
  if (!MAIL_MERGE_TARGET_FORMATS.includes(options.targetFormat)) {
    throw new UserFacingError('目标格式仅支持 pdf / docx / html / md');
  }
  const outputDir = (options.outputDir || '').trim();
  if (!outputDir) throw new UserFacingError('请选择输出目录');
  const template = await loadTemplate(options.templatePath);
  const table = await loadMailMergeData(options.dataPath, { sheetName: options.sheetName, rowRange: options.rowRange });
  const report = buildMailMergeReport(template.fields, table.columns);
  if (report.missingInData.length > 0) {
    throw new UserFacingError(`模板字段在数据表中缺失：${report.missingInData.join('、')}`);
  }
  if (table.rows.length === 0) throw new UserFacingError('数据表没有可生成的数据行');

  const maxRowsRaw = Number(options.maxRows);
  const maxRows = Number.isFinite(maxRowsRaw) && maxRowsRaw >= 1
    ? Math.min(DEFAULT_MAX_MAIL_MERGE_ROWS, Math.floor(maxRowsRaw))
    : DEFAULT_MAX_MAIL_MERGE_ROWS;
  const truncated = table.rows.length > maxRows;
  const rows = truncated ? table.rows.slice(0, maxRows) : table.rows;

  fs.mkdirSync(outputDir, { recursive: true });
  const stagingDir = options.packAsZip ? fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-mailmerge-')) : outputDir;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-mailmerge-tmp-'));
  const generatedPaths: string[] = [];
  let cancelled = false;
  try {
    for (let i = 0; i < rows.length; i += 1) {
      if (options.isCancelled?.()) {
        cancelled = true;
        break;
      }
      const outPath = await produceRowFile(template, rows[i], i + 1, options.targetFormat, stagingDir, tempDir, options);
      generatedPaths.push(assertInsideDir(stagingDir, outPath));
      options.onProgress?.({
        current: i + 1,
        total: rows.length,
        percent: Math.round(((i + 1) / rows.length) * 100)
      });
    }

    let zipPath: string | undefined;
    if (options.packAsZip) {
      if (generatedPaths.length > 0) {
        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        for (const filePath of generatedPaths) {
          zip.file(path.basename(filePath), await fs.promises.readFile(filePath));
        }
        const templateBase = sanitizeFileName(path.basename(options.templatePath, path.extname(options.templatePath)));
        const zipOut = nextAvailablePath(outputDir, `${templateBase}-mail-merge`, '.zip');
        fs.writeFileSync(zipOut, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
        zipPath = zipOut;
      }
      return {
        outputDir,
        outputs: zipPath ? [zipPath] : [],
        zipPath,
        generated: generatedPaths.length,
        totalRows: rows.length,
        truncated,
        cancelled,
        report
      };
    }
    return {
      outputDir,
      outputs: generatedPaths,
      generated: generatedPaths.length,
      totalRows: rows.length,
      truncated,
      cancelled,
      report
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    if (options.packAsZip) fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}
