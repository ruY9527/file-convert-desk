import * as fs from 'fs';
import * as path from 'path';
import { CompressionPreset, PdfCompressOptions, PdfCompressResult, PdfMetadata } from '../types';
import { UserFacingError } from './errors';
import { PdfPasswordError, classifyPdfPasswordError } from './pdf-password';
import { getPdfMetadata } from './pdf-tools';
import { loadPdfJs } from './dynamic-import';
import { ensureCanvasGlobals } from './canvas-env';

export type { CompressionPreset, PdfCompressOptions, PdfCompressResult };

export const PRESET_CONFIG: Record<CompressionPreset, { scale: number; jpegQuality: number }> = {
  light: { scale: 1.8, jpegQuality: 85 },
  balanced: { scale: 1.3, jpegQuality: 70 },
  extreme: { scale: 1.0, jpegQuality: 50 }
};

/** 计算体积节省百分比（保留 1 位小数） */
export function computeSavedPercent(originalSize: number, compressedSize: number): number {
  if (originalSize <= 0) return 0;
  return Math.round(((originalSize - compressedSize) / originalSize) * 1000) / 10;
}

/** 依据结果决定是否回退保留原文件（纯函数，便于单测） */
export function shouldKeepOriginal(originalSize: number, compressedSize: number): boolean {
  return compressedSize >= originalSize;
}

/**
 * 通过逐页栅格重采样压缩 PDF，附带「体积增大自动回退」保护。
 * 对扫描件/图片型 PDF 效果最佳；文字型 PDF 压缩后文字将不可选中。
 * 无论成功或失败都在 finally 中调用 pdf.destroy()。
 */
export async function compressPdf(options: PdfCompressOptions): Promise<PdfCompressResult> {
  const { inputPath, outputPath, preset, password } = options;
  if (!inputPath || !outputPath || !fs.existsSync(inputPath)) {
    throw new UserFacingError('找不到要压缩的 PDF 文件');
  }
  const config = PRESET_CONFIG[preset] || PRESET_CONFIG.balanced;
  const originalSize = fs.statSync(inputPath).size;
  const raw = new Uint8Array(fs.readFileSync(inputPath));
  const pdfjsLib = await loadPdfJs();

  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data: raw, password }).promise;
  } catch (error) {
    const code = classifyPdfPasswordError(error);
    if (code) throw new PdfPasswordError(code);
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }

  let metadata: PdfMetadata = {};
  try {
    metadata = await getPdfMetadata(inputPath, password);
  } catch {
    metadata = {};
  }

  try {
    const { PDFDocument } = await import('pdf-lib');
    const { createCanvas } = await ensureCanvasGlobals();
    const outDoc = await PDFDocument.create();

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: config.scale });
      const width = Math.max(1, Math.round(viewport.width));
      const height = Math.max(1, Math.round(viewport.height));
      const canvas = createCanvas(width, height);
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      await page.render({ canvasContext: context as any, viewport }).promise;
      const jpeg = canvas.toBuffer('image/jpeg', config.jpegQuality);
      const embedded = await outDoc.embedJpg(new Uint8Array(jpeg));
      const [origW, origH] = [page.getViewport({ scale: 1 }).width, page.getViewport({ scale: 1 }).height];
      const outPage = outDoc.addPage([origW, origH]);
      outPage.drawImage(embedded, { x: 0, y: 0, width: origW, height: origH });
      if (page.rotate) outPage.setRotation({ type: 'degrees', angle: page.rotate } as any);
    }

    if (metadata.title) outDoc.setTitle(metadata.title);
    if (metadata.author) outDoc.setAuthor(metadata.author);
    if (metadata.subject) outDoc.setSubject(metadata.subject);
    if (metadata.keywords?.length) outDoc.setKeywords(metadata.keywords);

    const compressed = await outDoc.save();
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });

    if (shouldKeepOriginal(originalSize, compressed.length)) {
      fs.copyFileSync(inputPath, outputPath);
      return {
        outputPath,
        originalSize,
        compressedSize: originalSize,
        savedPercent: 0,
        keptOriginal: true,
        warning: '压缩后体积未减小，已自动保留原文件以避免变大'
      };
    }

    fs.writeFileSync(outputPath, compressed);
    return {
      outputPath,
      originalSize,
      compressedSize: compressed.length,
      savedPercent: computeSavedPercent(originalSize, compressed.length),
      keptOriginal: false
    };
  } finally {
    await pdf.destroy();
  }
}
