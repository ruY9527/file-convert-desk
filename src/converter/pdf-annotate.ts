/**
 * PDF 轻量签名、印章、真实打码与文字标注后端（v2.5 阶段 3）
 *
 * 坐标系：统一使用 [0, 1] 归一化坐标，原点在页面左上角（与前端预览一致）。
 * 合成时显式做 PDF Y 轴翻转：pdfY = pageHeight - (y + height) * pageHeight。
 *
 * 安全关键：包含 type: 'redact' 标注的页面必须使用 pdfjs-dist + @napi-rs/canvas
 * 光栅化后物理涂黑/涂白再替换原页，确保底层文字彻底从输出文件中抹除、不可复制或提取；
 * 未打码页面保留原始矢量与可选中文字，仅用 pdf-lib 叠加签名/印章/文字图层。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { loadPdfJs } from './dynamic-import';
import { ensureCanvasGlobals } from './canvas-env';

export interface PdfOverlayBase {
  /** 0-based 页码 */
  pageIndex: number;
  /** 归一化坐标 [0, 1]，以页面左上角为原点 */
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PdfAnnotation =
  | (PdfOverlayBase & { type: 'image'; imagePngBase64: string })
  | (PdfOverlayBase & { type: 'redact'; color: '#000000' | '#ffffff' })
  | (PdfOverlayBase & { type: 'text'; text: string; fontSize: number; color: string });

export interface PdfRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const clamp01 = (value: number): number => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

/**
 * 归一化左上原点坐标 → PDF 左下原点坐标，显式 Y 轴翻转。
 * 纯函数，供单元测试直接验证坐标换算。
 */
export function toPdfRect(overlay: PdfOverlayBase, pageWidth: number, pageHeight: number): PdfRect {
  const x = clamp01(overlay.x);
  const y = clamp01(overlay.y);
  const width = clamp01(overlay.width);
  const height = clamp01(overlay.height);
  return {
    x: x * pageWidth,
    y: pageHeight - (y + height) * pageHeight,
    width: width * pageWidth,
    height: height * pageHeight
  };
}

/** 归一化坐标 → Canvas 像素坐标（左上原点，无需翻转） */
export function toCanvasRect(overlay: PdfOverlayBase, pixelWidth: number, pixelHeight: number): PdfRect {
  const rect = toPdfRect(overlay, 1, 1);
  return {
    x: rect.x * pixelWidth,
    y: (1 - rect.y - rect.height) * pixelHeight,
    width: rect.width * pixelWidth,
    height: rect.height * pixelHeight
  };
}

/** 按页分组并过滤越界/非法标注 */
export function groupAnnotations(annotations: PdfAnnotation[], pageCount: number): Map<number, PdfAnnotation[]> {
  const map = new Map<number, PdfAnnotation[]>();
  if (!Array.isArray(annotations)) return map;
  for (const item of annotations) {
    if (!item || !Number.isInteger(item.pageIndex) || item.pageIndex < 0 || item.pageIndex >= pageCount) continue;
    const list = map.get(item.pageIndex) || [];
    list.push(item);
    map.set(item.pageIndex, list);
  }
  return map;
}

/** 用 Canvas 将中文/英文文字预渲染为透明 PNG，便于 pdf-lib 在非光栅页上叠加 */
async function renderTextPng(text: string, fontSize: number, color: string): Promise<Buffer> {
  const { createCanvas } = await ensureCanvasGlobals();
  const safeSize = Math.max(8, Math.min(96, Number(fontSize) || 14));
  const font = `${safeSize * 3}px "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif`;
  const measure = createCanvas(8, 8).getContext('2d');
  measure.font = font;
  const width = Math.max(16, Math.ceil(measure.measureText(text).width) + 24);
  const height = Math.ceil(safeSize * 3 * 1.5) + 16;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  ctx.fillStyle = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#000000';
  ctx.textBaseline = 'top';
  ctx.fillText(text, 8, 8);
  return canvas.toBuffer('image/png');
}

interface CanvasRenderContext {
  fillRect: (x: number, y: number, w: number, h: number) => void;
  fillStyle: string;
  drawImage?: (image: unknown, x: number, y: number, w: number, h: number) => void;
  fillText?: (text: string, x: number, y: number) => void;
  font?: string;
  textBaseline?: string;
}

/** 在 Canvas 上物理绘制打码矩形（外扩 1px 防止抗锯齿边缘残留底层文字） */
function drawRedactionOnCanvas(ctx: CanvasRenderContext, item: Extract<PdfAnnotation, { type: 'redact' }>, pixelW: number, pixelH: number): void {
  const rect = toCanvasRect(item, pixelW, pixelH);
  ctx.fillStyle = item.color === '#ffffff' ? '#ffffff' : '#000000';
  ctx.fillRect(Math.max(0, rect.x - 1), Math.max(0, rect.y - 1), rect.width + 2, rect.height + 2);
}

/**
 * 合成 PDF 标注，输出新文件（绝不覆盖原文件）。
 * @param rasterScale 打码页光栅化倍率，默认 2
 */
export async function annotatePdf(
  inputPath: string,
  outputPath: string,
  annotations: PdfAnnotation[],
  options: { rasterScale?: number } = {}
): Promise<string> {
  if (!fs.existsSync(inputPath)) throw new UserFacingError(`找不到文件：${inputPath}`);
  const scale = options.rasterScale && options.rasterScale >= 1 ? Math.min(3, options.rasterScale) : 2;
  const raw = new Uint8Array(fs.readFileSync(inputPath));
  const { PDFDocument } = await import('pdf-lib');
  let sourceDoc: import('pdf-lib').PDFDocument;
  try {
    sourceDoc = await PDFDocument.load(raw);
  } catch {
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }

  const pageCount = sourceDoc.getPageCount();
  const grouped = groupAnnotations(annotations, pageCount);
  const outDoc = await PDFDocument.create();
  const pdfjsLib = await loadPdfJs();
  let pdfjsDoc: any;
  try {
    pdfjsDoc = await pdfjsLib.getDocument({ data: raw }).promise;

    for (let i = 0; i < pageCount; i += 1) {
      const items = grouped.get(i) || [];
      const srcPage = sourceDoc.getPage(i);
      const rotation = srcPage.getRotation().angle % 360;
      const hasRedact = items.some(item => item.type === 'redact');
      // 旋转页上的标注也走光栅路径，保证与预览坐标严格一致（兼容原有旋转角）
      const mustRaster = hasRedact || (rotation !== 0 && items.length > 0);

      if (!mustRaster) {
        const [copied] = await outDoc.copyPages(sourceDoc, [i]);
        outDoc.addPage(copied);
        if (items.length === 0) continue;

        const pageW = copied.getWidth();
        const pageH = copied.getHeight();
        for (const item of items) {
          const rect = toPdfRect(item, pageW, pageH);
          if (item.type === 'image') {
            const bytes = Buffer.from(item.imagePngBase64, 'base64');
            const image = await outDoc.embedPng(bytes);
            copied.drawImage(image, rect);
          } else if (item.type === 'text') {
            const png = await renderTextPng(item.text, item.fontSize, item.color);
            const image = await outDoc.embedPng(png);
            copied.drawImage(image, rect);
          }
        }
        continue;
      }

      // 安全打码：pdfjs + @napi-rs/canvas 渲染为高分辨率位图，物理覆盖后再替换原页
      const { createCanvas, loadImage } = await ensureCanvasGlobals();
      const pdfPage = await pdfjsDoc.getPage(i + 1);
      const viewport = pdfPage.getViewport({ scale });
      const pixelW = Math.max(1, Math.round(viewport.width));
      const pixelH = Math.max(1, Math.round(viewport.height));
      const canvas = createCanvas(pixelW, pixelH);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pixelW, pixelH);
      await pdfPage.render({ canvasContext: ctx as any, viewport }).promise;
      pdfPage.cleanup();

      // 先物理覆盖打码区域（彻底抹除文字），再叠加签名/印章/文字
      for (const item of items) {
        if (item.type === 'redact') drawRedactionOnCanvas(ctx as unknown as CanvasRenderContext, item, pixelW, pixelH);
      }
      for (const item of items) {
        const rect = toCanvasRect(item, pixelW, pixelH);
        if (item.type === 'image') {
          const image = await loadImage(Buffer.from(item.imagePngBase64, 'base64'));
          ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
        } else if (item.type === 'text') {
          const fontSize = Math.max(8, Math.min(96, Number(item.fontSize) || 14)) * scale;
          ctx.font = `${fontSize}px "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif`;
          ctx.fillStyle = /^#[0-9a-fA-F]{6}$/.test(item.color) ? item.color : '#000000';
          ctx.textBaseline = 'top';
          ctx.fillText(item.text, rect.x, rect.y);
        }
      }

      const png = canvas.toBuffer('image/png');
      const embedded = await outDoc.embedPng(png);
      // 以 pdfjs viewport 的视觉尺寸建页（旋转已烘焙进位图），避免二次旋转错位
      const outPage = outDoc.addPage([viewport.width, viewport.height]);
      outPage.drawImage(embedded, { x: 0, y: 0, width: viewport.width, height: viewport.height });
    }

    const bytes = await outDoc.save();
    const target = path.resolve(outputPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes);
    return target;
  } finally {
    if (pdfjsDoc) await pdfjsDoc.destroy();
  }
}

/** 生成红色/蓝色/黑色合法颜色值，供 UI 复用 */
export const ANNOTATION_COLORS = ['#000000', '#cf1322', '#1647a8'] as const;
export const REDACT_COLORS = ['#000000', '#ffffff'] as const;
