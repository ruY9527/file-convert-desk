/**
 * 结构化数据互转（v3.1 阶段 3）：
 * JSON ↔ YAML ↔ XML ↔ TSV ↔ CSV（Pretty / 压缩），仅按需动态加载轻量 yaml，
 * XML 复用安全解析器（禁用 DTD / 外部实体）；嵌套对象数组经深度受限的 flattenObject
 * 展平为 SheetData 直出 XLSX / CSV / MD 表格 / HTML / PDF；
 * 表格（CSV / XLSX / ODS / TSV）以首行作键反导 JSON / YAML。
 */
import { ConversionOptions, PdfHtmlOutput } from '../types';
import { UserFacingError } from './errors';
import { readTextWithEncoding } from './text-encoding';
import { decodeXmlEntities, parseXmlSafe, stripXmlDtd } from './xml-safe';
import { SpreadsheetConverter, SheetData } from './spreadsheet-converter';
import { readOdsSheetsFromFile } from './odf-converter';

export type DataFormat = 'json' | 'yaml' | 'xml' | 'tsv' | 'csv';
export type TableSourceFormat = 'csv' | 'tsv' | 'xlsx' | 'ods';

/** 最大输入字符数（防超大 JSON 拖垮渲染进程） */
export const MAX_DATA_CHARS = 20 * 1024 * 1024;
/** 最大展平深度，超过则序列化为 JSON 字符串 */
export const MAX_FLATTEN_DEPTH = 8;
/** 表格最大行数 */
export const MAX_TABLE_ROWS = 50000;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return String(value);
  }
}

/**
 * 将嵌套对象扁平化为点分键的标量字典（深度上限 8 层）。
 * 达到上限或遇到数组 / 日期时序列化为 JSON 字符串，杜绝爆栈。
 */
export function flattenObject(
  obj: Record<string, unknown>,
  prefix = '',
  maxDepth = MAX_FLATTEN_DEPTH,
  depth = 0
): Record<string, string> {
  const result: Record<string, string> = {};
  if (obj == null || typeof obj !== 'object') return result;
  for (const [key, value] of Object.entries(obj)) {
    const pathKey = prefix ? `${prefix}.${key}` : key;
    if (value == null) {
      result[pathKey] = '';
    } else if (isPlainObject(value) && depth + 1 < maxDepth) {
      Object.assign(result, flattenObject(value, pathKey, maxDepth, depth + 1));
    } else if (isPlainObject(value) || Array.isArray(value) || value instanceof Date) {
      result[pathKey] = safeStringify(value);
    } else {
      result[pathKey] = String(value);
    }
  }
  return result;
}

/** 按指定分隔符解析 RFC4180 风格文本（引号、转义双引号与 CRLF） */
export function parseDelimited(text: string, delimiter: ',' | '\t'): string[][] {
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
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

/** 表格首行作键，反向导出为对象数组 */
export function sheetToData(sheets: SheetData[]): Record<string, string>[] {
  const rows = sheets[0]?.rows || [];
  if (rows.length === 0) return [];
  const headers = rows[0].map((h, idx) => h.trim() || `column${idx + 1}`);
  return rows.slice(1, MAX_TABLE_ROWS + 1).map(row => {
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => { record[header] = row[idx] ?? ''; });
    return record;
  });
}

/** 将任意 JS 值转为 SheetData[]（对象数组 → 列头表；单对象 → 键值表） */
export function dataToSheets(value: unknown): SheetData[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return [{ name: 'Data', rows: [] }];
    if (value.every(item => isPlainObject(item))) {
      const flattened = value.map(item => flattenObject(item as Record<string, unknown>));
      const headers: string[] = [];
      for (const item of flattened) {
        for (const key of Object.keys(item)) {
          if (!headers.includes(key)) headers.push(key);
        }
      }
      const rows = [
        headers,
        ...flattened.map(item => headers.map(header => item[header] ?? ''))
      ];
      return [{ name: 'Data', rows: rows.slice(0, MAX_TABLE_ROWS + 1) }];
    }
    return [{ name: 'Data', rows: [['值'], ...value.map(item => [typeof item === 'object' ? safeStringify(item) : String(item ?? '')])] }];
  }
  if (isPlainObject(value)) {
    const flat = flattenObject(value);
    return [{ name: 'Data', rows: [['键', '值'], ...Object.entries(flat).map(([k, v]) => [k, v])] }];
  }
  return [{ name: 'Data', rows: [['值'], [value == null ? '' : String(value)]] }];
}

function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function validXmlName(name: string): string {
  const cleaned = String(name).replace(/[^A-Za-z0-9_.\-\u4E00-\u9FFF]/g, '_').replace(/^([0-9.-])/, '_$1');
  return cleaned || 'item';
}

/** 将 JS 值序列化为 XML 文本；Pretty 控制缩进，根节点固定为 root */
export function valueToXml(value: unknown, pretty = true): string {
  const nl = pretty ? '\n' : '';
  const indent = (level: number) => (pretty ? '  '.repeat(level) : '');
  const serialize = (val: unknown, tag: string, level: number): string => {
    const name = validXmlName(tag);
    if (Array.isArray(val)) {
      // 顶层数组用 <item> 包裹每个元素，避免多个 <root> 并列导致 XML 非法
      const itemTag = name === 'root' ? 'item' : name;
      return val.map(item => serialize(item, itemTag, level)).join(nl);
    }
    if (isPlainObject(val)) {
      const children = Object.entries(val).map(([key, child]) => serialize(child, key, level + 1));
      const inner = children.filter(Boolean).join(nl);
      return inner
        ? `${indent(level)}<${name}>${nl}${inner}${nl}${indent(level)}</${name}>`
        : `${indent(level)}<${name}/>`;
    }
    const text = val == null ? '' : (typeof val === 'object' ? safeStringify(val) : String(val));
    return `${indent(level)}<${name}>${escapeXmlText(text)}</${name}>`;
  };
  const header = `<?xml version="1.0" encoding="UTF-8"?>${nl}`;
  if (Array.isArray(value)) {
    const items = value.map(item => serialize(item, 'item', 1)).filter(Boolean).join(nl);
    return `${header}<root>${nl}${items}${nl}</root>${nl}`;
  }
  return `${header}${serialize(value, 'root', 0)}${nl}`;
}

function delimitedCell(text: string): string {
  return /[",\r\n\t]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function dataToDelimited(value: unknown, delimiter: ',' | '\t'): string {
  const sheets = dataToSheets(value);
  const rows = sheets[0]?.rows || [];
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const normalized = rows.map(row => {
    const copy = row.slice(0, width);
    while (copy.length < width) copy.push('');
    return copy;
  });
  return normalized.map(row => row.map(cell => delimitedCell(cell)).join(delimiter)).join('\r\n') + '\r\n';
}

/** 解析数据文本为统一 JS 值（XML 禁用 DTD / 外部实体，YAML 限制别名展开） */
export async function parseData(text: string, source: DataFormat): Promise<unknown> {
  const clean = text.replace(/^\uFEFF/, '');
  if (clean.length > MAX_DATA_CHARS) {
    throw new UserFacingError('数据文件过大，已阻止处理以防内存溢出');
  }
  switch (source) {
    case 'json':
      return JSON.parse(clean);
    case 'yaml': {
      const YAML = await import('yaml');
      return YAML.parse(clean, { maxAliasCount: 100 });
    }
    case 'xml': {
      const parsed = parseXmlSafe(stripXmlDtd(clean));
      return parsed && typeof parsed === 'object' ? parsed : { value: parsed };
    }
    case 'csv':
    case 'tsv':
      return sheetToData([{ name: 'Data', rows: parseDelimited(clean, source === 'tsv' ? '\t' : ',') }]);
  }
}

/** 将统一 JS 值序列化为目标数据文本 */
export async function serializeData(
  value: unknown,
  target: DataFormat,
  pretty = true
): Promise<Buffer> {
  switch (target) {
    case 'json':
      return Buffer.from(JSON.stringify(value, null, pretty ? 2 : 0), 'utf-8');
    case 'yaml': {
      const YAML = await import('yaml');
      return Buffer.from(YAML.stringify(value, {
        indent: 2,
        flow: !pretty,
        lineWidth: 0
      }), 'utf-8');
    }
    case 'xml':
      return Buffer.from(valueToXml(value, pretty), 'utf-8');
    case 'csv':
      return Buffer.from(dataToDelimited(value, ','), 'utf-8');
    case 'tsv':
      return Buffer.from(dataToDelimited(value, '\t'), 'utf-8');
  }
}

/** 读取表格类源文件为统一 SheetData[] */
async function readTableSheets(inputPath: string, source: TableSourceFormat): Promise<SheetData[]> {
  if (source === 'xlsx') return await new SpreadsheetConverter().readSheets(inputPath);
  if (source === 'ods') return await readOdsSheetsFromFile(inputPath);
  const text = readTextWithEncoding(inputPath);
  return [{ name: inputPath.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || 'Data',
    rows: parseDelimited(text, source === 'tsv' ? '\t' : ',') }];
}

const DATA_TARGETS = new Set<string>(['json', 'yaml', 'xml', 'csv', 'tsv']);
const TABLE_TARGETS = new Set<string>(['xlsx', 'md', 'html', 'pdf']);
const TABLE_SOURCES = new Set<string>(['csv', 'tsv', 'xlsx', 'ods']);

export class DataConverter {
  /** 转换结构化数据 / 表格到目标格式 */
  async convert(
    inputPath: string,
    source: DataFormat | TableSourceFormat,
    target: string,
    options: ConversionOptions
  ): Promise<Buffer | PdfHtmlOutput> {
    const pretty = options.jsonPretty !== false;
    const tableOut = TABLE_TARGETS.has(target);
    const dataOut = DATA_TARGETS.has(target);
    if (!tableOut && !dataOut) throw new Error(`暂不支持将数据转换为 ${target}`);

    // 表格 → 表格 直接透传，避免无谓的 JSON 往返
    if (TABLE_SOURCES.has(source) && tableOut) {
      const sheets = await readTableSheets(inputPath, source as TableSourceFormat);
      return await new SpreadsheetConverter().writeSheets(sheets, target, options);
    }

    // 表格 → 数据（首行作键反导 JSON / YAML / XML / CSV / TSV）
    if (TABLE_SOURCES.has(source) && dataOut) {
      const sheets = await readTableSheets(inputPath, source as TableSourceFormat);
      if (target === 'csv' || target === 'tsv') {
        return await new SpreadsheetConverter().writeSheets(sheets, target, options);
      }
      return await serializeData(sheetToData(sheets), target as DataFormat, pretty);
    }

    // 数据 → 数据 / 表格
    const raw = readTextWithEncoding(inputPath);
    const value = await parseData(raw, source as DataFormat);
    if (dataOut) {
      return await serializeData(value, target as DataFormat, pretty);
    }
    const sheets = dataToSheets(value);
    return await new SpreadsheetConverter().writeSheets(sheets, target, options);
  }
}

/** 已解析 XML 文本节点（供兼容性检查） */
export { decodeXmlEntities };
