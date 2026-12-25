/**
 * v4.9 阶段 1：图片联系表 / 网格拼图生成器（Contact Sheet）。
 * 100% 离线、零新增依赖：复用 @napi-rs/canvas 与 pdf-lib，
 * 将多张图片按 cols×rows 网格排布，支持可选文件名标签、间距、背景色，导出 PNG 或 A4 PDF。
 */
import * as fs from 'fs';
import * as path from 'path';

export interface ContactSheetOptions {
  inputPaths: string[];
  outputPath: string;
  format?: 'png' | 'pdf';
  columns?: number;
  rows?: number;
  cellWidth?: number;
  cellHeight?: number;
  gap?: number;
  background?: string;
  showCaptions?: boolean;
}

export interface ContactSheetResult {
  outputPath: string;
  format: 'png' | 'pdf';
  pageCount: number;
  imageCount: number;
  width: number;
  height: number;
}

function fitRect(srcW: number, srcH: number, boxW: number, boxH: number): { x: number; y: number; w: number; h: number } {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const scale = Math.min(boxW / safeW, boxH / safeH);
  const w = safeW * scale;
  const h = safeH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

/** 生成多图网格联系表（PNG 单页或 PDF 多页 A4） */
export async function buildImageContactSheet(options: ContactSheetOptions): Promise<ContactSheetResult> {
  if (!options.inputPaths || options.inputPaths.length === 0) {
    throw new Error('请至少提供一张图片');
  }
  const cols = Math.max(1, Math.min(8, Math.floor(options.columns || 3)));
  const rows = Math.max(1, Math.min(8, Math.floor(options.rows || 3)));
  const cellW = Math.max(80, Math.min(1200, Math.floor(options.cellWidth || 320)));
  const cellH = Math.max(80, Math.min(1200, Math.floor(options.cellHeight || 240)));
  const gap = Math.max(0, Math.min(64, Math.floor(options.gap ?? 16)));
  const bg = options.background || '#ffffff';
  const showCaptions = options.showCaptions !== false;
  const captionH = showCaptions ? 22 : 0;

  const format: 'png' | 'pdf' = options.format
    || (path.extname(options.outputPath).toLowerCase() === '.pdf' ? 'pdf' : 'png');
  const outPath = path.resolve(options.outputPath);

  const canvasPkg = await import('@napi-rs/canvas');
  const perPage = cols * rows;
  const sheetW = gap + cols * (cellW + gap);
  const sheetH = gap + rows * (cellH + captionH + gap);

  const validPaths = options.inputPaths.map(p => path.resolve(p)).filter(p => fs.existsSync(p));
  if (validPaths.length === 0) throw new Error('未找到有效的输入图片文件');

  const pageBuffers: Buffer[] = [];
  const totalPages = format === 'pdf' ? Math.ceil(validPaths.length / perPage) : 1;

  for (let p = 0; p < totalPages; p += 1) {
    const slice = format === 'pdf'
      ? validPaths.slice(p * perPage, (p + 1) * perPage)
      : validPaths.slice(0, perPage);
    const canvas = canvasPkg.createCanvas(sheetW, sheetH);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, sheetW, sheetH);

    for (let i = 0; i < slice.length; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = gap + col * (cellW + gap);
      const y = gap + row * (cellH + captionH + gap);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x, y, cellW, cellH);

      const img = await canvasPkg.loadImage(fs.readFileSync(slice[i]));
      const fitted = fitRect(img.width, img.height, cellW, cellH);
      ctx.drawImage(img, x + fitted.x, y + fitted.y, fitted.w, fitted.h);

      if (showCaptions) {
        ctx.fillStyle = '#334155';
        ctx.font = '12px sans-serif';
        const label = path.basename(slice[i]).slice(0, 32);
        ctx.fillText(label, x + 2, y + cellH + 15);
      }
    }

    pageBuffers.push(canvas.toBuffer('image/png'));
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (format === 'png') {
    fs.writeFileSync(outPath, pageBuffers[0]);
  } else {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    for (const buf of pageBuffers) {
      const png = await doc.embedPng(buf);
      const page = doc.addPage([595.28, 841.89]);
      const fitted = fitRect(png.width, png.height, 555.28, 801.89);
      page.drawImage(png, {
        x: 20 + fitted.x,
        y: 20 + fitted.y,
        width: fitted.w,
        height: fitted.h
      });
    }
    fs.writeFileSync(outPath, await doc.save());
  }

  return {
    outputPath: outPath,
    format,
    pageCount: totalPages,
    imageCount: validPaths.length,
    width: sheetW,
    height: sheetH
  };
}
