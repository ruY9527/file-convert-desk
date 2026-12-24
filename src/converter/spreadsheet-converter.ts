import * as fs from 'fs';
import * as path from 'path';
import { ConversionOptions, HtmlToPdfRenderer, PdfHtmlOutput } from '../types';
import { readTextWithEncoding } from './text-encoding';
import { escapeTableCell } from './markdown-table';
import { buildPdfHtml } from './pdf-styles';
import { extractTablesFromHtml, extractTablesFromMarkdown } from './table-extract';

export interface SheetData {
  name: string;
  rows: string[][];
}

/** 超过该行数时在转换进度中提示可能耗时 */
export const LARGE_SHEET_ROW_THRESHOLD = 10000;
/** 宽表格（列数超过该值）默认建议横向 PDF */
export const WIDE_TABLE_COLUMN_THRESHOLD = 6;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** RFC4180 风格 CSV 解析，兼容逗号与制表符分隔 */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delimiter = (firstLine.match(/,/g)?.length || 0) >= (firstLine.match(/\t/g)?.length || 0) ? ',' : '\t';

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

function csvCell(text: string): string {
  return /[",\r\n\t]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildCsv(rows: string[][]): string {
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function normalizeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet1';
}

/** 将不等长行补齐到同一列数，保证表格结构稳定 */
function normalizeRows(rows: string[][]): string[][] {
  const maxCols = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return rows.map(row => {
    const padded = row.slice(0, maxCols);
    while (padded.length < maxCols) padded.push('');
    return padded;
  });
}

export class SpreadsheetConverter {
  /** 读取 .xlsx / .csv 为统一 SheetData[]；xlsx 按需动态加载 */
  async readSheets(filePath: string): Promise<SheetData[]> {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.csv') {
      const text = readTextWithEncoding(filePath);
      return [{ name: path.basename(filePath, ext), rows: parseCsv(text) }];
    }

    const XLSX = await import('xlsx');
    const workbook = XLSX.read(fs.readFileSync(filePath), { type: 'buffer', cellDates: false });
    return workbook.SheetNames.map(name => {
      const sheet = workbook.Sheets[name];
      const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
        header: 1,
        raw: false,
        defval: '',
        blankrows: false
      }).map(row => row.map(cell => (cell == null ? '' : String(cell))));
      return { name, rows: normalizeRows(rows) };
    });
  }

  toMarkdown(sheets: SheetData[]): Buffer {
    const parts: string[] = [];
    for (const sheet of sheets) {
      if (sheets.length > 1) parts.push(`## ${sheet.name}\n`);
      const rows = normalizeRows(sheet.rows);
      if (rows.length === 0) continue;
      const width = rows[0].length;
      rows.forEach((row, index) => {
        const cells = row.map(cell => escapeTableCell(cell) || ' ');
        parts.push(`| ${cells.join(' | ')} |`);
        if (index === 0) parts.push(`| ${Array(width).fill('---').join(' | ')} |`);
      });
      parts.push('');
    }
    return Buffer.from(parts.join('\n').trim() + '\n', 'utf-8');
  }

  /** 表格专用样式（同时用于独立 HTML 输出与 PDF 内联样式） */
  private tableStyleCss(maxCols: number): string {
    const fontSize = maxCols > 10 ? '8px' : maxCols > WIDE_TABLE_COLUMN_THRESHOLD ? '10px' : '13px';
    return `
      table { border-collapse: collapse; width: 100%; margin-bottom: 1.5em; font-size: ${fontSize}; }
      th, td { border: 1px solid #d0d7de; padding: 6px 8px; text-align: left; word-break: break-word; }
      th { background-color: #dbeafe; font-weight: 600; }
      tr:nth-child(even) td { background-color: #f6f8fa; }
    `;
  }

  private maxColumns(sheets: SheetData[]): number {
    return sheets.reduce((max, sheet) =>
      Math.max(max, ...sheet.rows.map(row => row.length)), 0);
  }

  /** 生成带边框、表头底色与斑马纹的 HTML 表格 */
  toHtml(sheets: SheetData[]): string {
    const body = sheets.map(sheet => {
      const rows = normalizeRows(sheet.rows);
      if (rows.length === 0) return '';
      const title = sheets.length > 1 ? `<h2>${escapeHtml(sheet.name)}</h2>` : '';
      const tableRows = rows.map((row, index) => {
        const tag = index === 0 ? 'th' : 'td';
        const cells = row.map(cell => `<${tag}>${escapeHtml(cell).replace(/\n/g, '<br>')}</${tag}>`).join('');
        return `<tr>${cells}</tr>`;
      }).join('\n');
      return `${title}<table>\n${tableRows}\n</table>`;
    }).join('\n');

    return `<style>${this.tableStyleCss(this.maxColumns(sheets))}</style>\n${body}`;
  }

  /** 生成用于 printToPDF 的完整 HTML；宽表格默认横向布局 */
  toPdfHtml(sheets: SheetData[], options?: ConversionOptions): { html: string; options: ConversionOptions } {
    const maxCols = this.maxColumns(sheets);
    const effectiveOptions: ConversionOptions = { ...(options || { targetFormat: 'pdf' }) };
    if (maxCols > WIDE_TABLE_COLUMN_THRESHOLD && !effectiveOptions.pageOrientation) {
      effectiveOptions.pageOrientation = 'landscape';
    }
    if (maxCols > 10) effectiveOptions.margins = effectiveOptions.margins || 'narrow';
    return {
      html: buildPdfHtml(this.toHtml(sheets), effectiveOptions, this.tableStyleCss(maxCols)),
      options: effectiveOptions
    };
  }

  async toDocx(sheets: SheetData[]): Promise<Buffer> {
    const { Document, Packer, Paragraph, Table, TableRow, TableCell, WidthType, HeadingLevel } = await import('docx');
    const children: any[] = [];
    for (const sheet of sheets) {
      const rows = normalizeRows(sheet.rows);
      if (rows.length === 0) continue;
      if (sheets.length > 1) {
        children.push(new Paragraph({ text: sheet.name, heading: HeadingLevel.HEADING_2 }));
      }
      const tableRows = rows.map((row, index) => new TableRow({
        children: row.map(cell => new TableCell({
          width: { size: Math.round(100 / row.length), type: WidthType.PERCENTAGE },
          children: [new Paragraph({ text: cell })]
        })),
        tableHeader: index === 0
      }));
      children.push(new Table({ rows: tableRows, width: { size: 100, type: WidthType.PERCENTAGE } }));
      children.push(new Paragraph({ text: '' }));
    }
    const doc = new Document({ sections: [{ properties: {}, children }] });
    return await Packer.toBuffer(doc);
  }

  toText(sheets: SheetData[]): Buffer {
    const parts = sheets.map(sheet => {
      const header = sheets.length > 1 ? `=== ${sheet.name} ===\n` : '';
      return header + sheet.rows.map(row => row.join('\t')).join('\n');
    });
    return Buffer.from(parts.join('\n\n') + '\n', 'utf-8');
  }

  /** 输出 .xlsx（多 Sheet 分别写入），xlsx 按需动态加载 */
  async toXlsx(sheets: SheetData[]): Promise<Buffer> {
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();
    const used = new Set<string>();
    for (const sheet of sheets) {
      let name = normalizeSheetName(sheet.name);
      let suffix = 1;
      while (used.has(name)) {
        name = normalizeSheetName(`${sheet.name.slice(0, 27)}_${suffix}`);
        suffix += 1;
      }
      used.add(name);
      const worksheet = XLSX.utils.aoa_to_sheet(sheet.rows);
      XLSX.utils.book_append_sheet(workbook, worksheet, name);
    }
    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  /** 输出 .csv（取第一个表格） */
  toCsv(sheets: SheetData[]): Buffer {
    const rows = sheets[0]?.rows || [];
    return Buffer.from(buildCsv(normalizeRows(rows)), 'utf-8');
  }

  /** 将 Markdown / HTML 中提取的表格矩阵转为 SheetData[] */
  static tablesToSheets(tables: string[][][]): SheetData[] {
    return tables.map((rows, index) => ({
      name: `Sheet${index + 1}`,
      rows: normalizeRows(rows)
    }));
  }

  /** 从 Markdown/HTML 文本内容提取表格并输出目标格式 */
  async fromContent(
    content: string,
    sourceFormat: string,
    targetFormat: string,
    options: ConversionOptions
  ): Promise<Buffer | PdfHtmlOutput> {
    const tables = sourceFormat === 'md'
      ? extractTablesFromMarkdown(content)
      : extractTablesFromHtml(content);
    const sheets = SpreadsheetConverter.tablesToSheets(tables);
    if (sheets.length === 0) throw new Error('没有找到可导出的表格内容');
    return this.writeSheets(sheets, targetFormat, options);
  }

  /** 将统一 SheetData[] 输出为 CSV / XLSX / MD / HTML / TXT / DOCX / PDF */
  async writeSheets(
    sheets: SheetData[],
    targetFormat: string,
    options: ConversionOptions
  ): Promise<Buffer | PdfHtmlOutput> {
    switch (targetFormat) {
      case 'pdf': {
        const result = this.toPdfHtml(sheets, options);
        return { kind: 'pdf-html', html: result.html, options: result.options };
      }
      case 'docx': return await this.toDocx(sheets);
      case 'md': return this.toMarkdown(sheets);
      case 'html': return Buffer.from(this.toHtml(sheets), 'utf-8');
      case 'txt': return this.toText(sheets);
      case 'csv': return this.toCsv(sheets);
      case 'xlsx': return await this.toXlsx(sheets);
      default: throw new Error('不支持的表格目标格式');
    }
  }

  /** 统一转换入口：sourceFormat 为原始输入格式，targetFormat 为目标输出格式 */
  async convert(
    inputPath: string,
    sourceFormat: string,
    targetFormat: string,
    options: ConversionOptions,
    _htmlToPdf?: HtmlToPdfRenderer
  ): Promise<Buffer | PdfHtmlOutput> {
    if (sourceFormat === 'xlsx' || sourceFormat === 'csv') {
      const sheets = await this.readSheets(inputPath);
      return this.writeSheets(sheets, targetFormat, options);
    }
    const raw = readTextWithEncoding(inputPath);
    return this.fromContent(raw, sourceFormat, targetFormat, options);
  }
}
