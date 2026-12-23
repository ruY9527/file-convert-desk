import * as fs from 'fs';
import { detectFormat } from './index';
import { readTextWithEncoding } from './text-encoding';
import { sanitizeHtml } from './html-sanitize';
import { loadPdfJs } from './dynamic-import';
import { PdfPasswordError, classifyPdfPasswordError } from './pdf-password';

/** 支持纯文本提取的文档格式（跨格式 Diff / 字数统计 / 拆合共用） */
export const TEXT_DOC_FORMATS = ['pdf', 'docx', 'md', 'txt', 'html'] as const;
export type TextDocFormat = (typeof TEXT_DOC_FORMATS)[number];

export interface ExtractedDocText {
  text: string;
  format: TextDocFormat;
  truncated: boolean;
  notice?: string;
}

const MAX_TEXT_CHARS = 8 * 1024 * 1024;

/** 把 HTML 转为适合行级对比/统计的纯文本，保留段落与标题换行 */
export function htmlToPlainText(html: string): string {
  const safe = sanitizeHtml(html);
  const withBreaks = safe
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withBreaks)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
}

async function extractPdfText(filePath: string, password?: string): Promise<string> {
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdfjsLib = await loadPdfJs();
  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data, password }).promise;
  } catch (error) {
    if (classifyPdfPasswordError(error)) throw new PdfPasswordError(classifyPdfPasswordError(error)!);
    throw error;
  }
  try {
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i += 1) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let lastY: number | undefined;
      let current = '';
      for (const item of content.items as any[]) {
        if (typeof item.str !== 'string') continue;
        const y = Array.isArray(item.transform) ? item.transform[5] : undefined;
        if (lastY !== undefined && y !== undefined && Math.abs(y - lastY) > 2) {
          if (current.trim()) lines.push(current.trim());
          current = '';
        }
        current += item.str;
        if (item.hasEOL) {
          if (current.trim()) lines.push(current.trim());
          current = '';
        }
        lastY = y;
      }
      if (current.trim()) lines.push(current.trim());
      if (lines.length > 0) pages.push(lines.join('\n'));
    }
    return pages.join('\n\n');
  } finally {
    await pdf.destroy();
  }
}

async function extractDocxText(filePath: string): Promise<string> {
  const mammoth = await import('mammoth');
  const buffer = fs.readFileSync(filePath);
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
}

/**
 * 把任意受支持的文档提取为统一换行的纯文本，供字数统计、差异对比与拆合复用。
 * 忽略首尾空白由调用方按需处理；此处仅做换行符归一化（\r\n → \n）。
 */
export async function extractDocText(filePath: string, password?: string): Promise<ExtractedDocText> {
  const format = detectFormat(filePath);
  if (!TEXT_DOC_FORMATS.includes(format as TextDocFormat)) {
    throw new Error(`此功能仅支持 ${TEXT_DOC_FORMATS.join(' / ').toUpperCase()} 文档`);
  }
  let raw: string;
  if (format === 'pdf') raw = await extractPdfText(filePath, password);
  else if (format === 'docx') raw = await extractDocxText(filePath);
  else {
    const text = readTextWithEncoding(filePath);
    raw = format === 'html' ? htmlToPlainText(text) : text;
  }
  const normalized = raw.replace(/\r\n?/g, '\n');
  const truncated = normalized.length > MAX_TEXT_CHARS;
  return {
    text: truncated ? normalized.slice(0, MAX_TEXT_CHARS) : normalized,
    format: format as TextDocFormat,
    truncated,
    notice: truncated ? '文档过大，仅处理前部分内容。' : undefined
  };
}
