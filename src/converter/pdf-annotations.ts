/**
 * v3.8 阶段 1：PDF 批注与超链接离线提取。
 * 复用 pdfjs-dist page.getAnnotations()，提取 Text / Highlight / Underline / StrikeOut / FreeText / Link，
 * 过滤危险链接协议（javascript:/vbscript:/data:），支持导出 Markdown 读书笔记 / CSV / JSON。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { parsePageRanges } from './pdf-tools';
import { loadPdfJs } from './dynamic-import';
import { escapeFormulaCell } from './pdf-form';

export type PdfAnnotationKind = 'Text' | 'Highlight' | 'Underline' | 'StrikeOut' | 'FreeText' | 'Link' | 'Other';

export interface PdfExtractedAnnotation {
  page: number;
  kind: PdfAnnotationKind;
  subtype: string;
  author?: string;
  contents: string;
  url?: string;
  modifiedAt?: string;
}

export interface ExtractPdfAnnotationsOptions {
  inputPath: string;
  pageRanges?: string;
  types?: PdfAnnotationKind[];
  includeLinks?: boolean;
  outputPath?: string;
  format?: 'md' | 'csv' | 'json';
  escapeFormulaInjection?: boolean;
}

export interface ExtractPdfAnnotationsResult {
  inputPath: string;
  totalPages: number;
  annotations: PdfExtractedAnnotation[];
  countsByKind: Record<string, number>;
  outputPath?: string;
}

const KNOWN_KINDS = new Set<string>(['Text', 'Highlight', 'Underline', 'StrikeOut', 'FreeText', 'Link']);
const SAFE_URL_RE = /^(?:https?:\/\/|mailto:)/i;

/** 仅允许 http/https/mailto 外链，拦截 javascript:/vbscript:/data: 等危险协议 */
export function filterSafeAnnotationUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_URL_RE.test(trimmed)) return undefined;
  return trimmed;
}

function normalizeKind(subtype: string): PdfAnnotationKind {
  return KNOWN_KINDS.has(subtype) ? (subtype as PdfAnnotationKind) : 'Other';
}

function csvCell(value: string, escapeFormula: boolean): string {
  const safe = escapeFormula ? escapeFormulaCell(value) : value;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

/** 将提取出的批注列表渲染为 Markdown 读书笔记 */
export function formatAnnotationsMarkdown(title: string, annotations: PdfExtractedAnnotation[]): string {
  const lines: string[] = [`# ${title} — PDF 批注与链接`, ''];
  if (annotations.length === 0) {
    lines.push('_未提取到匹配的批注或超链接。_');
    return lines.join('\n');
  }
  const byPage = new Map<number, PdfExtractedAnnotation[]>();
  for (const ann of annotations) {
    const list = byPage.get(ann.page) || [];
    list.push(ann);
    byPage.set(ann.page, list);
  }
  for (const [page, list] of Array.from(byPage.entries()).sort((a, b) => a[0] - b[0])) {
    lines.push(`## 第 ${page} 页`, '');
    for (const item of list) {
      const authorPart = item.author ? `（${item.author}）` : '';
      if (item.kind === 'Link' && item.url) {
        const label = item.contents || item.url;
        lines.push(`- **[Link]** [${label}](${item.url})`);
      } else {
        const body = item.contents || '（无文本内容）';
        lines.push(`- **[${item.kind}]**${authorPart} ${body.replace(/\r?\n/g, ' ')}`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** 将批注列表渲染为 UTF-8 BOM CSV */
export function formatAnnotationsCsv(annotations: PdfExtractedAnnotation[], escapeFormula = true): string {
  const headers = ['page', 'kind', 'author', 'contents', 'url', 'modifiedAt'];
  const rows = [
    headers.join(','),
    ...annotations.map(item => [
      String(item.page),
      item.kind,
      item.author || '',
      item.contents || '',
      item.url || '',
      item.modifiedAt || ''
    ].map(cell => csvCell(cell, escapeFormula)).join(','))
  ];
  return `\uFEFF${rows.join('\r\n')}`;
}

/** 离线提取 PDF 批注与超链接，可选写入 MD / CSV / JSON 文件 */
export async function extractPdfAnnotations(
  options: ExtractPdfAnnotationsOptions
): Promise<ExtractPdfAnnotationsResult> {
  const inputPath = (options.inputPath || '').trim();
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new UserFacingError(`找不到 PDF 文件：${inputPath || '(空)'}`);
  }

  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(inputPath)), useSystemFonts: true }).promise;
  try {
    const totalPages: number = doc.numPages;
    const pages = parsePageRanges(options.pageRanges || '', totalPages);
    const includeLinks = options.includeLinks !== false;
    const typeFilter = Array.isArray(options.types) && options.types.length > 0 ? new Set(options.types) : null;
    const annotations: PdfExtractedAnnotation[] = [];
    const countsByKind: Record<string, number> = {};

    for (const pageNum of pages) {
      const page = await doc.getPage(pageNum);
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rawList: any[] = await page.getAnnotations({ intent: 'display' });
        for (const raw of rawList) {
          const subtype = String(raw?.subtype || 'Other');
          const kind = normalizeKind(subtype);
          if (kind === 'Link' && !includeLinks) continue;
          if (typeFilter && !typeFilter.has(kind)) continue;

          const contentsRaw = raw?.contentsObj?.str ?? raw?.contents ?? '';
          const contents = typeof contentsRaw === 'string' ? contentsRaw.trim() : '';
          const url = kind === 'Link' ? filterSafeAnnotationUrl(raw?.url || raw?.unsafeUrl) : undefined;

          if (kind === 'Link' && !url) continue;
          if (kind !== 'Link' && !contents && kind === 'Other') continue;

          const author = typeof raw?.titleObj?.str === 'string'
            ? raw.titleObj.str.trim()
            : (typeof raw?.title === 'string' ? raw.title.trim() : undefined);
          const modifiedAt = typeof raw?.modificationDate === 'string' ? raw.modificationDate : undefined;

          annotations.push({
            page: pageNum,
            kind,
            subtype,
            author: author || undefined,
            contents,
            url,
            modifiedAt
          });
          countsByKind[kind] = (countsByKind[kind] || 0) + 1;
        }
      } finally {
        if (typeof page.cleanup === 'function') page.cleanup();
      }
    }

    let outputPath: string | undefined;
    if (options.outputPath && options.outputPath.trim()) {
      outputPath = path.resolve(options.outputPath.trim());
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      const fmt = options.format || (outputPath.toLowerCase().endsWith('.csv') ? 'csv' : outputPath.toLowerCase().endsWith('.json') ? 'json' : 'md');
      const title = path.basename(inputPath, path.extname(inputPath));
      if (fmt === 'json') {
        fs.writeFileSync(outputPath, JSON.stringify(annotations, null, 2), 'utf-8');
      } else if (fmt === 'csv') {
        fs.writeFileSync(outputPath, formatAnnotationsCsv(annotations, options.escapeFormulaInjection !== false), 'utf-8');
      } else {
        fs.writeFileSync(outputPath, formatAnnotationsMarkdown(title, annotations), 'utf-8');
      }
    }

    return { inputPath: path.resolve(inputPath), totalPages, annotations, countsByKind, outputPath };
  } finally {
    await doc.destroy().catch(() => {});
  }
}
