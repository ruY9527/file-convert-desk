import * as fs from 'fs';
import * as path from 'path';
import { PdfToImageOptions, PdfToImageResult } from '../types';
import { UserFacingError } from './errors';
import { parsePageRanges } from './pdf-tools';
import { PdfPasswordError, classifyPdfPasswordError } from './pdf-password';
import { loadPdfJs } from './dynamic-import';
import { ensureCanvasGlobals } from './canvas-env';

export type { PdfToImageOptions, PdfToImageResult };

/** 纵向长图安全高度上限：超过则拦截，避免黑图或 OOM */
export const LONG_IMAGE_MAX_HEIGHT = 16000;

/** 校验并归一化转图参数 */
export function normalizeImageOptions(options: PdfToImageOptions): Required<Pick<PdfToImageOptions, 'format' | 'quality' | 'scale' | 'mode'>> & PdfToImageOptions {
  if (!options || !options.inputPath || !options.outputDir) {
    throw new UserFacingError('缺少源文件或输出目录');
  }
  if (options.format !== 'png' && options.format !== 'jpg') {
    throw new UserFacingError('图片格式仅支持 PNG 或 JPG');
  }
  if (!['files', 'zip', 'long-image'].includes(options.mode)) {
    throw new UserFacingError('不支持的图片导出模式');
  }
  const scale = options.scale === 1.5 || options.scale === 3 ? options.scale : 2;
  const rawQuality = Number(options.quality);
  const quality = Number.isFinite(rawQuality)
    ? Math.max(60, Math.min(100, Math.round(rawQuality)))
    : 90;
  return { ...options, format: options.format, quality, scale, mode: options.mode };
}

/** 计算散装文件名：base_page_001.png */
export function buildPageImageName(baseName: string, pageNumber: number, format: 'png' | 'jpg'): string {
  return `${baseName}_page_${String(pageNumber).padStart(3, '0')}.${format}`;
}

/**
 * 预估纵向长图总高度（pt × scale），超过 LONG_IMAGE_MAX_HEIGHT 时给出友好拦截提示。
 * 独立于渲染器，便于单元测试。
 */
export function assertLongImageHeight(pageHeights: number[], scale: number): number {
  const total = pageHeights.reduce((sum, height) => sum + Math.ceil(height * scale), 0);
  if (total > LONG_IMAGE_MAX_HEIGHT) {
    throw new UserFacingError(
      `纵向长图预估高度 ${total}px，超过安全上限 ${LONG_IMAGE_MAX_HEIGHT}px，可能导致图片失败或内存不足。请降低分辨率，或改用「ZIP 打包 / 散装目录」导出`
    );
  }
  return total;
}

interface RenderedPage {
  pageNumber: number;
  width: number;
  height: number;
  data: Buffer;
}

/** 由调用方注入的逐页渲染器，便于测试与按需加载 Canvas 依赖 */
export type PageImageRenderer = (
  pdf: any,
  pages: number[],
  options: { format: 'png' | 'jpg'; quality: number; scale: number }
) => AsyncIterable<RenderedPage>;

/** 默认逐页渲染器：pdfjs + @napi-rs/canvas，逐页释放 Canvas 引用 */
async function* defaultRenderPages(
  pdf: any,
  pages: number[],
  opts: { format: 'png' | 'jpg'; quality: number; scale: number }
): AsyncIterable<RenderedPage> {
  const { createCanvas } = await ensureCanvasGlobals();
  for (const pageNumber of pages) {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: opts.scale });
    const width = Math.round(viewport.width);
    const height = Math.round(viewport.height);
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    await page.render({ canvasContext: context as any, viewport }).promise;
    const data = opts.format === 'jpg'
      ? canvas.toBuffer('image/jpeg', opts.quality)
      : canvas.toBuffer('image/png');
    // canvas 仅存活于本次循环迭代，迭代结束后即可被 GC 回收，避免百页文档累积占用
    yield { pageNumber, width, height, data };
  }
}

/**
 * 将 PDF 指定页导出为 PNG/JPG，支持散装目录、ZIP 打包与纵向长图。
 * 无论成功或失败都会在 finally 中调用 pdf.destroy() 释放资源。
 */
export async function exportPdfToImages(
  options: PdfToImageOptions,
  renderPages: PageImageRenderer = defaultRenderPages
): Promise<PdfToImageResult> {
  const opts = normalizeImageOptions(options);
  if (!fs.existsSync(opts.inputPath)) {
    throw new UserFacingError(`找不到文件：${opts.inputPath}`);
  }

  const data = new Uint8Array(fs.readFileSync(opts.inputPath));
  const pdfjsLib = await loadPdfJs();
  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data, password: opts.password }).promise;
  } catch (error) {
    const passwordCode = classifyPdfPasswordError(error);
    if (passwordCode) throw new PdfPasswordError(passwordCode);
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }

  try {
    const selected = parsePageRanges(opts.pageRanges || '', pdf.numPages);
    const baseName = path.basename(opts.inputPath, path.extname(opts.inputPath));
    fs.mkdirSync(opts.outputDir, { recursive: true });

    if (opts.mode === 'long-image') {
      // 先估高再渲染，避免超过 Canvas 上限后才发现
      const heights: number[] = [];
      for (const pageNumber of selected) {
        const page = await pdf.getPage(pageNumber);
        heights.push(page.getViewport({ scale: opts.scale }).height);
      }
      assertLongImageHeight(heights, opts.scale);

      const { createCanvas, loadImage } = await import('@napi-rs/canvas');
      const widths: number[] = [];
      for (const pageNumber of selected) {
        const page = await pdf.getPage(pageNumber);
        widths.push(Math.round(page.getViewport({ scale: opts.scale }).width));
      }
      const longWidth = Math.max(...widths);
      const longHeight = Math.ceil(heights.reduce((sum, h) => sum + Math.ceil(h * opts.scale), 0));
      const longCanvas = createCanvas(longWidth, longHeight);
      const longCtx = longCanvas.getContext('2d');
      let offsetY = 0;
      for await (const rendered of renderPages(pdf, selected, opts)) {
        const image = await loadImage(rendered.data);
        longCtx.drawImage(image, 0, offsetY, rendered.width, rendered.height);
        offsetY += rendered.height;
      }
      const out = path.join(opts.outputDir, `${baseName}_long.${opts.format}`);
      fs.writeFileSync(out, opts.format === 'jpg'
        ? longCanvas.toBuffer('image/jpeg', opts.quality)
        : longCanvas.toBuffer('image/png'));
      return { outputs: [out], pageCount: selected.length, scale: opts.scale };
    }

    if (opts.mode === 'zip') {
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      for await (const rendered of renderPages(pdf, selected, opts)) {
        zip.file(buildPageImageName(baseName, rendered.pageNumber, opts.format), rendered.data);
      }
      const out = path.join(opts.outputDir, `${baseName}_images.zip`);
      fs.writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }));
      return { outputs: [out], pageCount: selected.length, scale: opts.scale };
    }

    const outputs: string[] = [];
    for await (const rendered of renderPages(pdf, selected, opts)) {
      const out = path.join(opts.outputDir, buildPageImageName(baseName, rendered.pageNumber, opts.format));
      fs.writeFileSync(out, rendered.data);
      outputs.push(out);
    }
    return { outputs, pageCount: selected.length, scale: opts.scale };
  } finally {
    await pdf.destroy();
  }
}
