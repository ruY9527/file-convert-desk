/**
 * v3.6 阶段 1：PDF 逐页视觉对比（Visual PDF Diff）。
 * 100% 离线、零新增依赖：复用 pdfjs-dist + @napi-rs/canvas 逐页光栅化与纯 JS 像素比对，
 * 逐页释放 Canvas 缓冲控制内存；支持容差调节、尺寸变更识别、取消令牌与差异报告 PDF/PNG 导出。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { parsePageRanges } from './pdf-tools';
import { loadPdfJs } from './dynamic-import';
import { ensureCanvasGlobals } from './canvas-env';

export const MAX_VISUAL_DIFF_PAGES = 100;
export const DEFAULT_VISUAL_DIFF_TOLERANCE = 24;
export const DEFAULT_VISUAL_DIFF_SCALE = 1.5;

export type PdfVisualDiffPageStatus = 'identical' | 'changed' | 'left-only' | 'right-only';

export interface PdfVisualDiffPageResult {
  page: number;
  status: PdfVisualDiffPageStatus;
  diffPercent: number;
  changedPixels: number;
  totalPixels: number;
  sizeChanged: boolean;
  width: number;
  height: number;
  /** 可选：仅在 includePreviews 为 true 时回传，供前端预览 */
  diffDataUrl?: string;
  leftDataUrl?: string;
  rightDataUrl?: string;
}

export interface PdfVisualDiffOptions {
  leftPath: string;
  rightPath: string;
  pageRanges?: string;
  scale?: number;
  tolerance?: number;
  includePreviews?: boolean;
  outputPdfPath?: string;
  onlyChangedPages?: boolean;
  outputImagesDir?: string;
  onProgress?: (info: { page: number; total: number; percent: number }) => void;
  isCancelled?: () => boolean;
}

export interface PdfVisualDiffResult {
  leftPath: string;
  rightPath: string;
  leftPageCount: number;
  rightPageCount: number;
  comparedPages: number;
  changedPageCount: number;
  pages: PdfVisualDiffPageResult[];
  outputPdfPath?: string;
  outputImages?: string[];
  cancelled: boolean;
}

export interface RgbaDiffSummary {
  width: number;
  height: number;
  totalPixels: number;
  changedPixels: number;
  diffPercent: number;
  sizeChanged: boolean;
  diffRgba: Uint8ClampedArray;
}

/** 纯函数：像素级对比两幅 RGBA 缓冲，生成淡化底图 + 红色差异高亮图 */
export function compareRgbaBuffers(
  left: Uint8ClampedArray | null,
  leftW: number,
  leftH: number,
  right: Uint8ClampedArray | null,
  rightW: number,
  rightH: number,
  tolerance: number = DEFAULT_VISUAL_DIFF_TOLERANCE
): RgbaDiffSummary {
  const width = Math.max(leftW, rightW, 1);
  const height = Math.max(leftH, rightH, 1);
  const totalPixels = width * height;
  const diffRgba = new Uint8ClampedArray(totalPixels * 4);
  const tol = Math.max(0, Math.min(255, Math.round(tolerance)));
  const sizeChanged = Boolean(left && right && (leftW !== rightW || leftH !== rightH));
  let changedPixels = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dstIdx = (y * width + x) * 4;
      const inLeft = left !== null && x < leftW && y < leftH;
      const inRight = right !== null && x < rightW && y < rightH;

      if (inLeft && inRight) {
        const lIdx = (y * leftW + x) * 4;
        const rIdx = (y * rightW + x) * 4;
        const dr = Math.abs(left[lIdx] - right[rIdx]);
        const dg = Math.abs(left[lIdx + 1] - right[rIdx + 1]);
        const db = Math.abs(left[lIdx + 2] - right[rIdx + 2]);
        const maxDelta = Math.max(dr, dg, db);

        if (maxDelta > tol) {
          changedPixels += 1;
          diffRgba[dstIdx] = 239;
          diffRgba[dstIdx + 1] = 68;
          diffRgba[dstIdx + 2] = 68;
          diffRgba[dstIdx + 3] = 255;
        } else {
          // 淡化原像素便于看清未变动的上下文
          const gray = Math.round((right[rIdx] + right[rIdx + 1] + right[rIdx + 2]) / 3);
          const muted = Math.round(gray * 0.35 + 165);
          diffRgba[dstIdx] = muted;
          diffRgba[dstIdx + 1] = muted;
          diffRgba[dstIdx + 2] = muted;
          diffRgba[dstIdx + 3] = 255;
        }
      } else if (inLeft) {
        changedPixels += 1;
        const lIdx = (y * leftW + x) * 4;
        diffRgba[dstIdx] = Math.round(left[lIdx] * 0.4 + 140);
        diffRgba[dstIdx + 1] = 90;
        diffRgba[dstIdx + 2] = 90;
        diffRgba[dstIdx + 3] = 255;
      } else if (inRight) {
        changedPixels += 1;
        const rIdx = (y * rightW + x) * 4;
        diffRgba[dstIdx] = 70;
        diffRgba[dstIdx + 1] = Math.round(right[rIdx + 1] * 0.4 + 110);
        diffRgba[dstIdx + 2] = 220;
        diffRgba[dstIdx + 3] = 255;
      } else {
        diffRgba[dstIdx] = 255;
        diffRgba[dstIdx + 1] = 255;
        diffRgba[dstIdx + 2] = 255;
        diffRgba[dstIdx + 3] = 255;
      }
    }
  }

  const diffPercent = totalPixels > 0 ? Number(((changedPixels / totalPixels) * 100).toFixed(2)) : 0;
  return { width, height, totalPixels, changedPixels, diffPercent, sizeChanged, diffRgba };
}

interface RenderedPage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  pngBuffer: Buffer;
}

async function renderPdfPageToRgba(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfDoc: any,
  pageNumber: number,
  scale: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createCanvas: (w: number, h: number) => any
): Promise<RenderedPage> {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const width = Math.max(1, Math.round(viewport.width));
  const height = Math.max(1, Math.round(viewport.height));
  const canvas = createCanvas(width, height);
  try {
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const imageData = ctx.getImageData(0, 0, width, height);
    const rgba = new Uint8ClampedArray(imageData.data);
    const pngBuffer: Buffer = canvas.toBuffer('image/png');
    return { width, height, rgba, pngBuffer };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    if (typeof page.cleanup === 'function') page.cleanup();
  }
}

function encodeRgbaToPng(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createCanvas: (w: number, h: number) => any
): Buffer {
  const canvas = createCanvas(width, height);
  try {
    const ctx = canvas.getContext('2d');
    const imageData = ctx.createImageData(width, height);
    imageData.data.set(rgba);
    ctx.putImageData(imageData, 0, 0);
    return canvas.toBuffer('image/png');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 逐页视觉对比两份 PDF，支持容差、高亮图预览与差异报告 PDF/PNG 导出 */
export async function comparePdfsVisually(options: PdfVisualDiffOptions): Promise<PdfVisualDiffResult> {
  const leftPath = (options.leftPath || '').trim();
  const rightPath = (options.rightPath || '').trim();
  if (!leftPath || !fs.existsSync(leftPath)) throw new UserFacingError(`找不到左侧 PDF：${leftPath || '(空)'}`);
  if (!rightPath || !fs.existsSync(rightPath)) throw new UserFacingError(`找不到右侧 PDF：${rightPath || '(空)'}`);

  await ensureCanvasGlobals();
  const canvasMod = await import('@napi-rs/canvas');
  const createCanvas = canvasMod.createCanvas;
  const pdfjs = await loadPdfJs();

  const leftDoc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(leftPath)), useSystemFonts: true }).promise;
  const rightDoc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(rightPath)), useSystemFonts: true }).promise;

  try {
    const leftPageCount: number = leftDoc.numPages;
    const rightPageCount: number = rightDoc.numPages;
    const maxPages = Math.max(leftPageCount, rightPageCount);
    if (maxPages <= 0) throw new UserFacingError('PDF 没有可对比的页面');

    const selectedPages = parsePageRanges(options.pageRanges || '', maxPages);
    if (selectedPages.length > MAX_VISUAL_DIFF_PAGES) {
      throw new UserFacingError(`单次视觉对比最多支持 ${MAX_VISUAL_DIFF_PAGES} 页，请使用页码范围分批对比`);
    }

    const scale = options.scale && options.scale > 0 ? Math.min(3, Math.max(0.5, options.scale)) : DEFAULT_VISUAL_DIFF_SCALE;
    const tolerance = options.tolerance ?? DEFAULT_VISUAL_DIFF_TOLERANCE;
    const pages: PdfVisualDiffPageResult[] = [];
    const diffPngsForReport: { page: number; status: PdfVisualDiffPageStatus; png: Buffer; width: number; height: number }[] = [];
    const outputImages: string[] = [];
    let cancelled = false;

    if (options.outputImagesDir) {
      fs.mkdirSync(path.resolve(options.outputImagesDir), { recursive: true });
    }

    for (let i = 0; i < selectedPages.length; i += 1) {
      if (options.isCancelled?.()) {
        cancelled = true;
        break;
      }
      const pageNum = selectedPages[i];
      const leftRendered = pageNum <= leftPageCount
        ? await renderPdfPageToRgba(leftDoc, pageNum, scale, createCanvas)
        : null;
      const rightRendered = pageNum <= rightPageCount
        ? await renderPdfPageToRgba(rightDoc, pageNum, scale, createCanvas)
        : null;

      const summary = compareRgbaBuffers(
        leftRendered ? leftRendered.rgba : null,
        leftRendered ? leftRendered.width : 0,
        leftRendered ? leftRendered.height : 0,
        rightRendered ? rightRendered.rgba : null,
        rightRendered ? rightRendered.width : 0,
        rightRendered ? rightRendered.height : 0,
        tolerance
      );

      let status: PdfVisualDiffPageStatus;
      if (!leftRendered) status = 'right-only';
      else if (!rightRendered) status = 'left-only';
      else status = summary.changedPixels > 0 || summary.sizeChanged ? 'changed' : 'identical';

      const needPng = Boolean(options.includePreviews || options.outputPdfPath || options.outputImagesDir);
      const diffPng = needPng ? encodeRgbaToPng(summary.diffRgba, summary.width, summary.height, createCanvas) : null;

      if (diffPng && options.outputPdfPath && (!options.onlyChangedPages || status !== 'identical')) {
        diffPngsForReport.push({ page: pageNum, status, png: diffPng, width: summary.width, height: summary.height });
      }
      if (diffPng && options.outputImagesDir && (!options.onlyChangedPages || status !== 'identical')) {
        const imgPath = path.join(path.resolve(options.outputImagesDir), `diff-page-${String(pageNum).padStart(3, '0')}.png`);
        fs.writeFileSync(imgPath, diffPng);
        outputImages.push(imgPath);
      }

      const item: PdfVisualDiffPageResult = {
        page: pageNum,
        status,
        diffPercent: summary.diffPercent,
        changedPixels: summary.changedPixels,
        totalPixels: summary.totalPixels,
        sizeChanged: summary.sizeChanged,
        width: summary.width,
        height: summary.height
      };
      if (options.includePreviews && diffPng) {
        item.diffDataUrl = `data:image/png;base64,${diffPng.toString('base64')}`;
        if (leftRendered) item.leftDataUrl = `data:image/png;base64,${leftRendered.pngBuffer.toString('base64')}`;
        if (rightRendered) item.rightDataUrl = `data:image/png;base64,${rightRendered.pngBuffer.toString('base64')}`;
      }
      pages.push(item);

      options.onProgress?.({
        page: i + 1,
        total: selectedPages.length,
        percent: Math.round(((i + 1) / selectedPages.length) * 100)
      });
    }

    let outputPdfPath: string | undefined;
    if (options.outputPdfPath && diffPngsForReport.length > 0) {
      const { PDFDocument } = await import('pdf-lib');
      const reportDoc = await PDFDocument.create();
      for (const entry of diffPngsForReport) {
        const img = await reportDoc.embedPng(entry.png);
        const page = reportDoc.addPage([entry.width, entry.height]);
        page.drawImage(img, { x: 0, y: 0, width: entry.width, height: entry.height });
      }
      outputPdfPath = path.resolve(options.outputPdfPath);
      fs.mkdirSync(path.dirname(outputPdfPath), { recursive: true });
      fs.writeFileSync(outputPdfPath, await reportDoc.save());
    }

    return {
      leftPath: path.resolve(leftPath),
      rightPath: path.resolve(rightPath),
      leftPageCount,
      rightPageCount,
      comparedPages: pages.length,
      changedPageCount: pages.filter(p => p.status !== 'identical').length,
      pages,
      outputPdfPath,
      outputImages: options.outputImagesDir ? outputImages : undefined,
      cancelled
    };
  } finally {
    await leftDoc.destroy().catch(() => {});
    await rightDoc.destroy().catch(() => {});
  }
}
