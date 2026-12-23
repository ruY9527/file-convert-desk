import * as fs from 'fs';
import { detectFormat } from '../converter';
import { readTextWithEncoding } from '../converter/text-encoding';
import { sanitizeHtml } from '../converter/html-sanitize';
import { classifyPdfPasswordError } from '../converter/pdf-password';
import { PreviewContent } from '../types';
import { loadPdfJs } from '../converter/dynamic-import';
import { ensureCanvasGlobals } from '../converter/canvas-env';

const MAX_TEXT_BYTES = 5 * 1024 * 1024;
const MAX_PDF_BYTES = 50 * 1024 * 1024;
const MAX_PREVIEW_PAGES = 5;

function truncateText(text: string): { content: string; truncated: boolean } {
  if (Buffer.byteLength(text, 'utf-8') <= MAX_TEXT_BYTES) return { content: text, truncated: false };
  return { content: text.slice(0, MAX_TEXT_BYTES), truncated: true };
}

async function previewPdf(filePath: string): Promise<PreviewContent> {
  if (fs.statSync(filePath).size > MAX_PDF_BYTES) {
    return {
      kind: 'text',
      content: '',
      truncated: true,
      notice: '文件较大，无法预览。请转换后打开输出文件查看。'
    };
  }

  const pdfjsLib = await loadPdfJs();
  const data = new Uint8Array(fs.readFileSync(filePath));
  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data }).promise;
  } catch (error) {
    if (classifyPdfPasswordError(error)) {
      return { kind: 'text', content: '', truncated: false, notice: '此文件有密码保护，无法预览。' };
    }
    throw error;
  }

  try {
    const { createCanvas } = await ensureCanvasGlobals();
    const limit = Math.min(MAX_PREVIEW_PAGES, pdf.numPages);
    const images: string[] = [];

    for (let i = 1; i <= limit; i += 1) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1.2 });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      await page.render({
        canvasContext: canvas.getContext('2d') as any,
        viewport
      }).promise;
      images.push(canvas.toBuffer('image/png').toString('base64'));
    }

    return {
      kind: 'pdf-pages',
      content: JSON.stringify(images),
      truncated: pdf.numPages > limit,
      notice: pdf.numPages > limit
        ? `文件共 ${pdf.numPages} 页，仅预览前 ${limit} 页。`
        : undefined,
      pageCount: pdf.numPages
    };
  } finally {
    await pdf.destroy();
  }
}

export interface PdfThumbnail {
  /** 0-based 原页码 */
  sourceIndex: number;
  /** base64 PNG */
  data: string;
  width: number;
  height: number;
}

/**
 * 低分辨率懒渲染指定 PDF 页缩略图（默认 scale 0.35），供 PdfOrganizer 按可视区域按需加载。
 * 单次加载 PDF、逐页释放 Canvas，最后 destroy 释放资源。
 */
export async function renderPdfThumbnails(
  filePath: string,
  pageIndices: number[],
  scale = 0.35
): Promise<PdfThumbnail[]> {
  if (!fs.existsSync(filePath)) throw new Error(`找不到文件：${filePath}`);
  const pdfjsLib = await loadPdfJs();
  const data = new Uint8Array(fs.readFileSync(filePath));
  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data }).promise;
  } catch (error) {
    if (classifyPdfPasswordError(error)) {
      throw new Error('此 PDF 有密码保护，暂不支持可视化整理');
    }
    throw error;
  }
  const { createCanvas } = await ensureCanvasGlobals();
  const results: PdfThumbnail[] = [];
  try {
    for (const index of pageIndices) {
      if (!Number.isInteger(index) || index < 0 || index >= pdf.numPages) continue;
      const page = await pdf.getPage(index + 1);
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      await page.render({
        canvasContext: canvas.getContext('2d') as any,
        viewport
      }).promise;
      results.push({
        sourceIndex: index,
        data: canvas.toBuffer('image/png').toString('base64'),
        width: Math.round(viewport.width),
        height: Math.round(viewport.height)
      });
    }
    return results;
  } finally {
    await pdf.destroy();
  }
}

/** 读取只读预览内容。所有 HTML 都经过清洗，PDF 只渲染前几页。 */
export async function readPreviewContent(filePath: string): Promise<PreviewContent> {
  const format = detectFormat(filePath);

  if (format === 'pdf') return previewPdf(filePath);

  if (format === 'docx') {
    const mammoth = await import('mammoth');
    const html = (await mammoth.convertToHtml({ buffer: fs.readFileSync(filePath) })).value;
    const { content, truncated } = truncateText(html);
    return {
      kind: 'html',
      content: sanitizeHtml(content),
      truncated,
      notice: truncated ? '文件较大，仅预览前部分内容。' : undefined
    };
  }

  const raw = readTextWithEncoding(filePath);
  const { content, truncated } = truncateText(raw);
  const notice = truncated ? '文件较大，仅预览前部分内容。' : undefined;

  if (format === 'html') {
    return { kind: 'html', content: sanitizeHtml(content), truncated, notice };
  }
  if (format === 'md') {
    return { kind: 'markdown', content, truncated, notice };
  }
  return { kind: 'text', content, truncated, notice };
}
