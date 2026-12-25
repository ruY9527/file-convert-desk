/**
 * v3.6 阶段 3：批量图片精修与隐私去 EXIF。
 * 100% 离线、零新增依赖：复用 @napi-rs/canvas 重编码，天然彻底剥离 EXIF / GPS / 相机型号等元数据；
 * 支持等比缩放、调质压缩、文字水印、独立输出目录（绝不原地覆盖原图）与前后体积统计。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { assertInsideDir, sanitizeFileName } from './mail-merge';

export type ImageBatchTargetFormat = 'keep' | 'png' | 'jpg' | 'webp';
export type ImageWatermarkPosition = 'bottom-right' | 'center' | 'tile';

export interface ImageBatchOptions {
  inputPaths: string[];
  outputDir: string;
  targetFormat?: ImageBatchTargetFormat;
  quality?: number;
  maxWidth?: number;
  maxHeight?: number;
  scalePercent?: number;
  stripExif?: boolean;
  watermark?: {
    text: string;
    fontSize?: number;
    opacity?: number;
    position?: ImageWatermarkPosition;
  };
}

export interface ImageBatchItemResult {
  inputPath: string;
  outputPath: string;
  beforeBytes: number;
  afterBytes: number;
  width: number;
  height: number;
}

export interface ImageBatchResult {
  outputDir: string;
  succeeded: ImageBatchItemResult[];
  failed: { inputPath: string; error: string }[];
  totalBeforeBytes: number;
  totalAfterBytes: number;
  savedPercent: number;
}

export const MAX_IMAGE_BATCH_FILES = 500;

/** 纯函数：计算等比缩放后的目标尺寸 */
export function computeResizedDimensions(
  srcW: number,
  srcH: number,
  opts: { maxWidth?: number; maxHeight?: number; scalePercent?: number }
): { width: number; height: number } {
  let w = Math.max(1, Math.round(srcW));
  let h = Math.max(1, Math.round(srcH));

  if (opts.scalePercent && opts.scalePercent > 0 && opts.scalePercent !== 100) {
    const ratio = Math.min(4, Math.max(0.05, opts.scalePercent / 100));
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  if (opts.maxWidth && opts.maxWidth > 0 && w > opts.maxWidth) {
    const ratio = opts.maxWidth / w;
    w = Math.max(1, Math.round(opts.maxWidth));
    h = Math.max(1, Math.round(h * ratio));
  }

  if (opts.maxHeight && opts.maxHeight > 0 && h > opts.maxHeight) {
    const ratio = opts.maxHeight / h;
    h = Math.max(1, Math.round(opts.maxHeight));
    w = Math.max(1, Math.round(w * ratio));
  }

  return { width: w, height: h };
}

function resolveTargetExt(inputPath: string, targetFormat: ImageBatchTargetFormat): 'png' | 'jpg' | 'webp' {
  if (targetFormat !== 'keep') return targetFormat;
  const ext = path.extname(inputPath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'jpg';
  if (ext === '.webp') return 'webp';
  return 'png';
}

function samePath(a: string, b: string): boolean {
  const pa = path.resolve(a);
  const pb = path.resolve(b);
  return process.platform === 'win32' ? pa.toLowerCase() === pb.toLowerCase() : pa === pb;
}

/** 批量处理图片（缩放、调质、水印、去 EXIF/GPS），强制不原地覆盖原图 */
export async function processImageBatch(options: ImageBatchOptions): Promise<ImageBatchResult> {
  if (!Array.isArray(options.inputPaths) || options.inputPaths.length === 0) {
    throw new UserFacingError('请至少选择一张图片');
  }
  if (options.inputPaths.length > MAX_IMAGE_BATCH_FILES) {
    throw new UserFacingError(`单次最多处理 ${MAX_IMAGE_BATCH_FILES} 张图片`);
  }
  const outputDir = path.resolve((options.outputDir || '').trim());
  if (!options.outputDir || !options.outputDir.trim()) {
    throw new UserFacingError('请指定输出目录');
  }

  const canvasMod = await import('@napi-rs/canvas');
  const { createCanvas, loadImage } = canvasMod;
  fs.mkdirSync(outputDir, { recursive: true });

  const targetFormat = options.targetFormat || 'keep';
  const quality = Math.max(10, Math.min(100, Math.round(options.quality ?? 85)));
  const succeeded: ImageBatchItemResult[] = [];
  const failed: { inputPath: string; error: string }[] = [];
  const used = new Set<string>();
  let totalBeforeBytes = 0;
  let totalAfterBytes = 0;

  for (const inputPath of options.inputPaths) {
    try {
      if (!fs.existsSync(inputPath)) throw new UserFacingError('文件不存在');
      const beforeBytes = fs.statSync(inputPath).size;
      const img = await loadImage(fs.readFileSync(inputPath));
      const { width, height } = computeResizedDimensions(img.width, img.height, {
        maxWidth: options.maxWidth,
        maxHeight: options.maxHeight,
        scalePercent: options.scalePercent
      });

      const outExt = resolveTargetExt(inputPath, targetFormat);
      const canvas = createCanvas(width, height);
      let outBuf: Buffer;
      try {
        const ctx = canvas.getContext('2d');
        if (outExt === 'jpg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);

        const wmText = options.watermark?.text?.trim();
        if (wmText) {
          const fontSize = Math.max(10, Math.min(200, Math.round(options.watermark?.fontSize || Math.max(16, Math.round(width / 25)))));
          const opacity = Math.max(0.05, Math.min(1, options.watermark?.opacity ?? 0.35));
          const pos = options.watermark?.position || 'bottom-right';
          ctx.save();
          ctx.globalAlpha = opacity;
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = 'rgba(0,0,0,0.45)';
          ctx.lineWidth = Math.max(1, Math.round(fontSize / 14));
          ctx.font = `600 ${fontSize}px sans-serif`;

          if (pos === 'center') {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.strokeText(wmText, width / 2, height / 2);
            ctx.fillText(wmText, width / 2, height / 2);
          } else if (pos === 'tile') {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const stepX = Math.max(140, fontSize * wmText.length * 1.4);
            const stepY = Math.max(100, fontSize * 3.2);
            for (let y = stepY / 2; y < height + stepY; y += stepY) {
              for (let x = stepX / 2; x < width + stepX; x += stepX) {
                ctx.save();
                ctx.translate(x, y);
                ctx.rotate(-Math.PI / 6);
                ctx.strokeText(wmText, 0, 0);
                ctx.fillText(wmText, 0, 0);
                ctx.restore();
              }
            }
          } else {
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            const pad = Math.max(12, Math.round(fontSize * 0.7));
            ctx.strokeText(wmText, width - pad, height - pad);
            ctx.fillText(wmText, width - pad, height - pad);
          }
          ctx.restore();
        }

        // 重编码天然剥离 EXIF / GPS / XMP 元数据
        if (outExt === 'jpg') outBuf = canvas.toBuffer('image/jpeg', quality);
        else if (outExt === 'webp') outBuf = canvas.toBuffer('image/webp', quality);
        else outBuf = canvas.toBuffer('image/png');
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }

      const rawBase = sanitizeFileName(path.basename(inputPath, path.extname(inputPath))) || 'image';
      let filename = `${rawBase}.${outExt}`;
      let outPath = path.join(outputDir, filename);
      let seq = 2;
      while (used.has(filename.toLowerCase()) || samePath(outPath, inputPath)) {
        filename = `${rawBase}_processed_${seq}.${outExt}`;
        outPath = path.join(outputDir, filename);
        seq += 1;
      }
      used.add(filename.toLowerCase());
      assertInsideDir(outputDir, outPath);

      fs.writeFileSync(outPath, outBuf);
      totalBeforeBytes += beforeBytes;
      totalAfterBytes += outBuf.length;
      succeeded.push({
        inputPath: path.resolve(inputPath),
        outputPath: outPath,
        beforeBytes,
        afterBytes: outBuf.length,
        width,
        height
      });
    } catch (err) {
      failed.push({ inputPath, error: err instanceof Error ? err.message : String(err) });
    }
  }

  const savedPercent = totalBeforeBytes > 0
    ? Number((((totalBeforeBytes - totalAfterBytes) / totalBeforeBytes) * 100).toFixed(1))
    : 0;

  return {
    outputDir,
    succeeded,
    failed,
    totalBeforeBytes,
    totalAfterBytes,
    savedPercent
  };
}
