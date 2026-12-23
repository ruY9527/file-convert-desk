import * as fs from 'fs';
import * as path from 'path';
import { ImagesToPdfOptions } from '../types';
import { UserFacingError } from './errors';

export type { ImagesToPdfOptions };

/** 页面尺寸（pt） */
const PAGE_SIZES = {
  A4: { width: 595.28, height: 841.89 },
  Letter: { width: 612, height: 792 }
};

const MARGIN_PT: Record<ImagesToPdfOptions['margin'], number> = {
  none: 0,
  narrow: 18,
  normal: 36
};

const SUPPORTED_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/** 归一化并校验参数 */
export function normalizeImagesToPdfOptions(options: ImagesToPdfOptions): ImagesToPdfOptions {
  if (!options || !Array.isArray(options.inputPaths) || options.inputPaths.length === 0 || !options.outputPath) {
    throw new UserFacingError('请选择要合成的图片与输出路径');
  }
  const pageMode = ['fit-image', 'A4', 'Letter'].includes(options.pageMode) ? options.pageMode : 'fit-image';
  const margin = ['none', 'narrow', 'normal'].includes(options.margin) ? options.margin : 'normal';
  const rawQ = Number(options.jpegQuality);
  const jpegQuality = Number.isFinite(rawQ) ? Math.max(60, Math.min(100, Math.round(rawQ))) : 85;
  return { ...options, pageMode, margin, autoRotate: options.autoRotate !== false, jpegQuality };
}

/** 计算单张图片在目标页面中的绘制矩形（等比居中，不拉伸） */
export function computeImagePlacement(
  imageWidth: number,
  imageHeight: number,
  options: Pick<ImagesToPdfOptions, 'pageMode' | 'margin' | 'autoRotate'>
): { pageWidth: number; pageHeight: number; x: number; y: number; drawWidth: number; drawHeight: number } {
  const margin = MARGIN_PT[options.margin];
  if (options.pageMode === 'fit-image') {
    // 1px 约等于 0.75pt，保证像素密度合理
    const pageWidth = Math.max(1, imageWidth * 0.75 + margin * 2);
    const pageHeight = Math.max(1, imageHeight * 0.75 + margin * 2);
    return {
      pageWidth,
      pageHeight,
      x: margin,
      y: margin,
      drawWidth: imageWidth * 0.75,
      drawHeight: imageHeight * 0.75
    };
  }

  const base = PAGE_SIZES[options.pageMode];
  const landscape = options.autoRotate && imageWidth > imageHeight;
  const pageWidth = landscape ? base.height : base.width;
  const pageHeight = landscape ? base.width : base.height;
  const availW = Math.max(1, pageWidth - margin * 2);
  const availH = Math.max(1, pageHeight - margin * 2);
  const ratio = Math.min(availW / imageWidth, availH / imageHeight);
  const drawWidth = imageWidth * ratio;
  const drawHeight = imageHeight * ratio;
  return {
    pageWidth,
    pageHeight,
    x: margin + (availW - drawWidth) / 2,
    y: margin + (availH - drawHeight) / 2,
    drawWidth,
    drawHeight
  };
}

interface EmbeddedImage {
  bytes: Uint8Array;
  kind: 'png' | 'jpg';
  width: number;
  height: number;
}

/** 读取并按需转码单张图片（WebP → JPEG 通过 @napi-rs/canvas，零原生编译） */
async function loadImageBytes(inputPath: string, jpegQuality: number): Promise<EmbeddedImage> {
  if (!fs.existsSync(inputPath)) {
    throw new UserFacingError(`找不到图片：${path.basename(inputPath)}`);
  }
  const ext = path.extname(inputPath).toLowerCase();
  if (!SUPPORTED_IMAGE_EXT.has(ext)) {
    throw new UserFacingError(`不支持的图片格式 ${ext || '未知'}，仅支持 PNG / JPG / WebP`);
  }
  const raw = fs.readFileSync(inputPath);
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(raw);
  const width = img.width;
  const height = img.height;
  if (!width || !height) {
    throw new UserFacingError(`图片已损坏或无法读取：${path.basename(inputPath)}`);
  }
  if (ext === '.png') {
    return { bytes: new Uint8Array(raw), kind: 'png', width, height };
  }
  // JPG 直接嵌入；WebP 或未指定压缩时也可直接嵌入 JPEG
  if (ext === '.jpg' || ext === '.jpeg') {
    return { bytes: new Uint8Array(raw), kind: 'jpg', width, height };
  }
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').drawImage(img, 0, 0);
  const jpeg = canvas.toBuffer('image/jpeg', jpegQuality);
  return { bytes: new Uint8Array(jpeg), kind: 'jpg', width, height };
}

/**
 * 按输入顺序将 PNG/JPG/WebP 批量合成为单个 PDF。
 * 逐张释放临时 Buffer，不挤压内存。
 */
export async function imagesToPdf(options: ImagesToPdfOptions): Promise<string> {
  const opts = normalizeImagesToPdfOptions(options);
  const outDir = path.dirname(path.resolve(opts.outputPath));
  fs.mkdirSync(outDir, { recursive: true });

  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (const inputPath of opts.inputPaths) {
    const img = await loadImageBytes(inputPath, opts.jpegQuality || 85);
    const placement = computeImagePlacement(img.width, img.height, opts);
    const page = doc.addPage([placement.pageWidth, placement.pageHeight]);
    const embedded = img.kind === 'png'
      ? await doc.embedPng(img.bytes)
      : await doc.embedJpg(img.bytes);
    page.drawImage(embedded, {
      x: placement.x,
      y: placement.y,
      width: placement.drawWidth,
      height: placement.drawHeight
    });
  }
  const bytes = await doc.save();
  fs.writeFileSync(opts.outputPath, bytes);
  return opts.outputPath;
}
