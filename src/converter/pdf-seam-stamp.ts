/**
 * v5.1 阶段 1：PDF 骑缝章自动切片与多页盖章（Seam Stamp）。
 * 100% 离线、零新增依赖：复用 @napi-rs/canvas 与 pdf-lib，
 * 将一张 PNG/JPG 印章等宽切片均匀盖在多页 PDF 右侧边缘（合同/标书防替换刚需）。
 */
import * as fs from 'fs';
import * as path from 'path';

export interface PdfSeamStampOptions {
  inputPath: string;
  stampImagePath: string;
  outputPath: string;
  skipFirstPage?: boolean;
  /** 跳过最后一页（如封底），默认 false */
  skipLastPage?: boolean;
  /** 骑缝盖章边缘：right（右侧，默认）或 left（左侧） */
  edge?: 'right' | 'left';
  /** 印章在页面上的显示高度（pt），默认 110 */
  stampHeightPt?: number;
  /** 纵向相对比例（0.05 ~ 0.95），默认 0.5 居中 */
  verticalRatio?: number;
  /** 透明度（0.1 ~ 1.0），默认 0.85 */
  opacity?: number;
}

export interface PdfSeamStampResult {
  outputPath: string;
  stampedPages: number;
  totalPages: number;
}

/** 将印章图片按页数等宽切片并盖在 PDF 右侧骑缝位置 */
export async function applyPdfSeamStamp(options: PdfSeamStampOptions): Promise<PdfSeamStampResult> {
  const srcPdf = path.resolve(options.inputPath);
  const stampFile = path.resolve(options.stampImagePath);
  const dstPdf = path.resolve(options.outputPath);
  if (!fs.existsSync(srcPdf)) throw new Error(`找不到 PDF 文件：${srcPdf}`);
  if (!fs.existsSync(stampFile)) throw new Error(`找不到印章图片：${stampFile}`);
  if (srcPdf === dstPdf) throw new Error('输出路径不能与源文件相同，已拒绝覆盖');

  const { PDFDocument } = await import('pdf-lib');
  const canvasPkg = await import('@napi-rs/canvas');

  const doc = await PDFDocument.load(fs.readFileSync(srcPdf), { ignoreEncryption: false });
  const totalPages = doc.getPageCount();
  const startIdx = options.skipFirstPage ? 1 : 0;
  const endExclusive = options.skipLastPage ? Math.max(startIdx, totalPages - 1) : totalPages;
  const targetIndices = Array.from({ length: Math.max(0, endExclusive - startIdx) }, (_, i) => startIdx + i);
  if (targetIndices.length === 0) throw new Error('没有可加盖骑缝章的目标页面');
  const edge = options.edge === 'left' ? 'left' : 'right';

  const img = await canvasPkg.loadImage(fs.readFileSync(stampFile));
  const sliceCount = targetIndices.length;
  const sliceW = Math.max(1, img.width / sliceCount);
  const stampH = Math.max(30, Math.min(300, options.stampHeightPt || 110));
  const vRatio = Math.max(0.05, Math.min(0.95, options.verticalRatio ?? 0.5));
  const opacity = Math.max(0.1, Math.min(1, options.opacity ?? 0.85));

  for (let i = 0; i < sliceCount; i += 1) {
    const sx = i * sliceW;
    const sw = i === sliceCount - 1 ? Math.max(1, img.width - sx) : sliceW;
    const canvas = canvasPkg.createCanvas(Math.max(1, Math.round(sw)), img.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, sx, 0, sw, img.height, 0, 0, canvas.width, canvas.height);
    const slicePng = await doc.embedPng(canvas.toBuffer('image/png'));

    const page = doc.getPage(targetIndices[i]);
    const { width, height } = page.getSize();
    const drawW = (sw / Math.max(1, img.height)) * stampH;
    const y = Math.max(0, Math.min(height - stampH, height * vRatio - stampH / 2));
    page.drawImage(slicePng, {
      x: edge === 'left' ? 0 : Math.max(0, width - drawW),
      y,
      width: drawW,
      height: stampH,
      opacity
    });
  }

  fs.mkdirSync(path.dirname(dstPdf), { recursive: true });
  fs.writeFileSync(dstPdf, await doc.save());

  return {
    outputPath: dstPdf,
    stampedPages: sliceCount,
    totalPages
  };
}
