/**
 * OpenDocument 开源办公格式（v3.1 阶段 2）：
 * .odt / .ods / .odp 均为 Zip + content.xml，复用 jszip + fast-xml-parser（禁用 DTD/外部实体），
 * 并复用既有 HTML / 表格 / 演示文稿输出链路，零重型新依赖。
 */
import { ConversionOptions, PdfHtmlOutput } from '../types';
import { UserFacingError } from './errors';
import { parseXmlSafe, createSafeXmlParser } from './xml-safe';
import { buildPdfHtml } from './pdf-styles';
import { HTMLConverter } from './html-converter';
import { SpreadsheetConverter, SheetData } from './spreadsheet-converter';
import { PPTXConverter, SlideData } from './pptx-converter';

/** 单行最大列数上限，防 number-columns-repeated 触发 OOM */
export const MAX_ODS_COLUMNS_PER_ROW = 256;
/** 单工作表最大行数上限 */
export const MAX_ODS_ROWS_PER_SHEET = 50000;
/** content.xml 最大允许字符数（防解压炸弹） */
const MAX_CONTENT_XML_CHARS = 50 * 1024 * 1024;

const asArray = <T>(value: T | T[] | undefined | null): T[] => {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 递归提取 ODF 节点内的可见文本，处理 text:s / text:tab / text:line-break */
export function collectOdfText(node: any): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectOdfText).join('');
  let out = '';
  for (const [key, value] of Object.entries(node)) {
    if (key === '#text') out += String(value);
    else if (key.startsWith('@_')) continue;
    else if (key === 'text:s') {
      const count = Number((value as any)?.['@_text:c'] ?? 1);
      out += ' '.repeat(Number.isFinite(count) ? Math.max(1, Math.min(count, 100)) : 1);
    } else if (key === 'text:tab') out += '\t';
    else if (key === 'text:line-break') out += '\n';
    else out += collectOdfText(value);
  }
  return out;
}

async function readOdfContentXml(inputPath: string, ordered = false): Promise<{ body: any; orderedBody: any }> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await import('fs').then(fs => fs.readFileSync(inputPath)));
  const entry = zip.file('content.xml');
  if (!entry) throw new UserFacingError('这不是有效的 OpenDocument 文件（缺少 content.xml）');
  const xml = await entry.async('string');
  if (xml.length > MAX_CONTENT_XML_CHARS) throw new UserFacingError('文档内容过大，已阻止处理以防内存溢出');
  const parsed = parseXmlSafe(xml);
  const body = parsed?.['office:document-content']?.['office:body'];
  if (!ordered) return { body, orderedBody: null };
  const orderedRoot = createSafeXmlParser(true).parse(xml);
  return { body, orderedBody: findOrderedKey(orderedRoot, 'office:text') };
}

/** 在 preserveOrder 解析树中查找指定标签的首个内容数组 */
function findOrderedKey(items: any, key: string): any[] | null {
  if (!Array.isArray(items)) return null;
  for (const item of items) {
    for (const [k, value] of Object.entries(item)) {
      if (k === key) return Array.isArray(value) ? value : [];
      const found = findOrderedKey(value, key);
      if (found) return found;
    }
  }
  return null;
}

function orderedAttrs(item: any): Record<string, string> {
  return item[':@'] || {};
}

/** 保序提取 ODF 混合内容文本（文本、span、空格、制表符、换行严格按文档顺序） */
function collectOrderedText(items: any[]): string {
  if (!Array.isArray(items)) return '';
  let out = '';
  for (const item of items) {
    for (const [key, value] of Object.entries(item)) {
      if (key === ':@') continue;
      if (key === '#text') out += String(value);
      else if (key === 'text:s') {
        const raw = Number(orderedAttrs(item)['@_text:c'] ?? 1);
        out += ' '.repeat(Number.isFinite(raw) ? Math.max(1, Math.min(raw, 100)) : 1);
      } else if (key === 'text:tab') out += '\t';
      else if (key === 'text:line-break') out += '\n';
      else out += collectOrderedText(value as any[]);
    }
  }
  return out;
}

function collectOrderedParagraphs(items: any[]): string {
  const parts: string[] = [];
  for (const item of items) {
    for (const [key, value] of Object.entries(item)) {
      if (key === 'text:p') parts.push(collectOrderedText(value as any[]).trim());
      else if (!key.startsWith('@') && key !== '#text') parts.push(...collectOrderedParagraphs(value as any[]));
    }
  }
  return parts.join('\n');
}

function orderedRowToCells(items: any[]): string[] {
  const cells: string[] = [];
  const pushRepeated = (text: string, repeat: number) => {
    const allowed = Math.min(repeat, MAX_ODS_COLUMNS_PER_ROW - cells.length);
    for (let i = 0; i < allowed; i += 1) cells.push(text);
  };
  for (const item of items) {
    for (const [key, value] of Object.entries(item)) {
      if (key !== 'table:table-cell' && key !== 'table:covered-table-cell') continue;
      if (cells.length >= MAX_ODS_COLUMNS_PER_ROW) break;
      const attrs = orderedAttrs(item);
      const rawRepeat = Number(attrs['@_table:number-columns-repeated'] ?? 1);
      const repeat = Number.isFinite(rawRepeat) ? Math.max(1, Math.min(rawRepeat, 100000)) : 1;
      const text = collectOrderedParagraphs(value as any[]);
      pushRepeated(text || String(attrs['@_office:value'] ?? ''), repeat);
    }
  }
  while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

function orderedTableToRows(items: any[]): string[][] {
  const rows: string[][] = [];
  for (const item of items) {
    for (const [key, value] of Object.entries(item)) {
      if (key === 'table:table-header-rows') {
        rows.unshift(...orderedTableToRows(value as any[]));
      } else if (key === 'table:table-row') {
        const cells = orderedRowToCells(value as any[]);
        if (cells.length === 0) continue;
        const rawRepeat = Number(orderedAttrs(item)['@_table:number-rows-repeated'] ?? 1);
        const repeat = Number.isFinite(rawRepeat) ? Math.max(1, Math.min(rawRepeat, 1000)) : 1;
        const allowed = Math.min(repeat, MAX_ODS_ROWS_PER_SHEET - rows.length);
        for (let i = 0; i < allowed; i += 1) rows.push([...cells]);
        if (rows.length >= MAX_ODS_ROWS_PER_SHEET) return rows;
      }
    }
  }
  return rows;
}

function rowsToHtmlTable(rows: string[][]): string {
  const htmlRows = rows.map((row, index) => {
    const cellTag = index === 0 ? 'th' : 'td';
    return `<tr>${row.map(cell => `<${cellTag}>${escapeHtml(cell).replace(/\n/g, '<br>')}</${cellTag}>`).join('')}</tr>`;
  }).join('\n');
  return `<table>\n${htmlRows}\n</table>`;
}

function renderOrderedOdtBlocks(items: any[]): string {
  if (!Array.isArray(items)) return '';
  let html = '';
  for (const item of items) {
    for (const [key, value] of Object.entries(item)) {
      if (key === ':@' || key === '#text') continue;
      const children = Array.isArray(value) ? value : [];
      if (key === 'text:h') {
        const rawLevel = Number(orderedAttrs(item)['@_text:outline-level'] ?? 1);
        const level = Number.isFinite(rawLevel) ? Math.max(1, Math.min(6, Math.round(rawLevel))) : 1;
        html += `<h${level}>${escapeHtml(collectOrderedText(children).trim())}</h${level}>`;
      } else if (key === 'text:p') {
        html += `<p>${escapeHtml(collectOrderedText(children).trim())}</p>`;
      } else if (key === 'text:list') {
        const listItems = children.filter(child => child['text:list-item']);
        html += `<ul>${listItems.map(li => `<li>${renderOrderedOdtBlocks(li['text:list-item'])}</li>`).join('')}</ul>`;
      } else if (key === 'table:table') {
        const rows = orderedTableToRows(children);
        if (rows.length > 0) html += rowsToHtmlTable(rows);
      } else {
        html += renderOrderedOdtBlocks(children);
      }
    }
  }
  return html;
}

function odfCellText(cell: any): string {
  const paragraphs = asArray(cell?.['text:p']).map(p => collectOdfText(p).trim());
  if (paragraphs.length > 0) return paragraphs.join('\n');
  const value = cell?.['@_office:value'] ?? cell?.['@_office:date-value'] ?? cell?.['@_office:string-value'];
  return value != null ? String(value) : '';
}

/** 展开 ODF 表格行：忽略行尾空重复列，单行严格限制在 MAX_ODS_COLUMNS_PER_ROW 内 */
export function expandOdfRow(row: any): string[] {
  const cells: string[] = [];
  const pushRepeated = (text: string, repeat: number) => {
    const allowed = Math.min(repeat, MAX_ODS_COLUMNS_PER_ROW - cells.length);
    for (let i = 0; i < allowed; i += 1) cells.push(text);
  };
  for (const key of ['table:table-cell', 'table:covered-table-cell']) {
    for (const cell of asArray(row?.[key])) {
      if (cells.length >= MAX_ODS_COLUMNS_PER_ROW) break;
      const rawRepeat = Number(cell?.['@_table:number-columns-repeated'] ?? 1);
      const repeat = Number.isFinite(rawRepeat) ? Math.max(1, Math.min(rawRepeat, 100000)) : 1;
      pushRepeated(odfCellText(cell), repeat);
    }
  }
  // 行尾连续空列（含超大 number-columns-repeated 空列）直接裁掉
  while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

/** 解析 ODF table:table 为二维矩阵 */
export function expandOdfTable(tableEl: any): string[][] {
  const rows: string[][] = [];
  const appendRows = (rowNodes: any[]) => {
    for (const rowEl of rowNodes) {
      const cells = expandOdfRow(rowEl);
      if (cells.length === 0) continue;
      const rawRepeat = Number(rowEl?.['@_table:number-rows-repeated'] ?? 1);
      const repeat = Number.isFinite(rawRepeat) ? Math.max(1, Math.min(rawRepeat, 1000)) : 1;
      const allowed = Math.min(repeat, MAX_ODS_ROWS_PER_SHEET - rows.length);
      for (let i = 0; i < allowed; i += 1) rows.push([...cells]);
      if (rows.length >= MAX_ODS_ROWS_PER_SHEET) return;
    }
  };
  appendRows(asArray(tableEl?.['table:table-header-rows']?.['table:table-row']));
  appendRows(asArray(tableEl?.['table:table-row']));
  return rows;
}

/** 解析 .ods 多工作表为 SheetData[] */
export function parseOdsSheets(body: any): SheetData[] {
  return asArray(body?.['office:spreadsheet']?.['table:table']).map((tableEl, index) => ({
    name: String(tableEl?.['@_table:name'] || `Sheet${index + 1}`),
    rows: expandOdfTable(tableEl)
  })).filter(sheet => sheet.rows.length > 0);
}

/** 解析 .odp 每页文本与备注为 SlideData[] */
export function parseOdpSlides(body: any): SlideData[] {
  return asArray(body?.['office:presentation']?.['draw:page']).map((page, pageIndex) => {
    let title: string | undefined;
    const paragraphs: string[] = [];
    const tables: string[][][] = [];

    for (const frame of asArray(page?.['draw:frame'])) {
      const cls = frame?.['@_presentation:class'];
      const box = frame?.['draw:text-box'];
      const lines = [
        ...asArray(box?.['text:h']),
        ...asArray(box?.['text:p'])
      ].map(node => collectOdfText(node).trim()).filter(Boolean);
      if (cls === 'title' && !title && lines.length > 0) {
        title = lines.join(' ');
      } else {
        paragraphs.push(...lines);
      }
    }
    for (const shape of asArray(page?.['draw:custom-shape'])) {
      const lines = asArray(shape?.['text:p']).map(node => collectOdfText(node).trim()).filter(Boolean);
      paragraphs.push(...lines);
    }
    for (const tableEl of asArray(page?.['table:table'])) {
      const rows = expandOdfTable(tableEl);
      if (rows.length > 0) tables.push(rows);
    }
    const notesLines = asArray(page?.['presentation:notes']).flatMap(notes =>
      asArray(notes?.['draw:frame']).flatMap(frame =>
        asArray(frame?.['draw:text-box']?.['text:p']).map(node => collectOdfText(node).trim())
      )
    ).filter(Boolean);
    return {
      index: pageIndex + 1,
      title,
      paragraphs,
      tables,
      notes: notesLines.length > 0 ? notesLines.join('\n') : undefined
    };
  });
}

/** 从 .ods 文件直接读取 SheetData[]，供结构化数据反导复用 */
export async function readOdsSheetsFromFile(inputPath: string): Promise<SheetData[]> {
  const { body } = await readOdfContentXml(inputPath);
  return parseOdsSheets(body);
}

export class OdfConverter {
  async convert(
    inputPath: string,
    source: 'odt' | 'ods' | 'odp',
    target: string,
    options: ConversionOptions
  ): Promise<Buffer | PdfHtmlOutput> {
    const { body, orderedBody } = await readOdfContentXml(inputPath, source === 'odt');
    if (!body) throw new UserFacingError('OpenDocument 文件内容为空或结构无效');

    if (source === 'odt') {
      const html = renderOrderedOdtBlocks(orderedBody || []);
      switch (target) {
        case 'html': return Buffer.from(html, 'utf-8');
        case 'md': return await new HTMLConverter().toMarkdown(html);
        case 'txt': return await new HTMLConverter().toText(html);
        case 'docx': return await new HTMLConverter().toDOCX(html, options);
        case 'pdf': return { kind: 'pdf-html', html: buildPdfHtml(html, options), options };
        default: throw new Error(`暂不支持将 ODT 转换为 ${target}`);
      }
    }

    if (source === 'ods') {
      const sheets = parseOdsSheets(body);
      if (sheets.length === 0) throw new Error('ODS 中没有解析到有效工作表');
      return await new SpreadsheetConverter().writeSheets(sheets, target, options);
    }

    if (source === 'odp') {
      const slides = parseOdpSlides(body);
      if (slides.length === 0) throw new Error('ODP 中没有解析到幻灯片');
      const pptx = new PPTXConverter();
      switch (target) {
        case 'md': return pptx.toMarkdown(slides);
        case 'html': return Buffer.from(pptx.toHtml(slides), 'utf-8');
        case 'txt': return pptx.toText(slides);
        case 'docx': return await pptx.toDocx(slides);
        case 'pdf': return { kind: 'pdf-html', html: buildPdfHtml(pptx.toHtml(slides), options), options };
        default: throw new Error(`暂不支持将 ODP 转换为 ${target}`);
      }
    }
    throw new Error(`暂不支持格式：${source}`);
  }
}
