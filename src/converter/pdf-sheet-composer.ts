/**
 * v3.8 阶段 1：证件与发票 A4 一键拼版器。
 * 严格按 PDF 物理单位换算（1mm = 72 / 25.4 pt），A4 = 210mm × 297mm：
 * - id-card 模式：身份证正反面按真实 85.6mm × 54mm 尺寸居中排版，可选虚线裁剪框；
 * - receipt-grid 模式：电子发票 PDF 或图片按 1 / 2 / 4 / 6 / 9 宫格等比缩放排到 A4，绝不拉伸变形。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';

export const MM_TO_PT = 72 / 25.4;
export const A4_WIDTH_PT = 210 * MM_TO_PT;
export const A4_HEIGHT_PT = 297 * MM_TO_PT;
export const ID_CARD_WIDTH_PT = 85.6 * MM_TO_PT;
export const ID_CARD_HEIGHT_PT = 54 * MM_TO_PT;

export interface IdCardComposeOptions {
  frontImagePath: string;
  backImagePath?: string;
  outputPath: string;
  scaleFactor?: number;
  drawBorder?: boolean;
  gapMm?: number;
}

export interface ReceiptGridOptions {
  inputPaths: string[];
  outputPath: string;
  perSheet: 1 | 2 | 4 | 6 | 9;
  marginMm?: number;
  gapMm?: number;
  drawCutLines?: boolean;
}

let pdfLibPromise: Promise<typeof import('pdf-lib')> | null = null;
async function getPdfLib(): Promise<typeof import('pdf-lib')> {
  if (!pdfLibPromise) pdfLibPromise = import('pdf-lib');
  return pdfLibPromise;
}

/** 计算等比居中适应目标框的矩形 */
export function fitBoxCentered(
  srcW: number,
  srcH: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): { x: number; y: number; width: number; height: number } {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const scale = Math.min(boxW / safeW, boxH / safeH);
  const width = safeW * scale;
  const height = safeH * scale;
  return {
    x: boxX + (boxW - width) / 2,
    y: boxY + (boxH - height) / 2,
    width,
    height
  };
}

/** 网格行列布局（纵向 A4 优化） */
export function getReceiptGridLayout(perSheet: 1 | 2 | 4 | 6 | 9): { cols: number; rows: number } {
  switch (perSheet) {
    case 1: return { cols: 1, rows: 1 };
    case 2: return { cols: 1, rows: 2 };
    case 4: return { cols: 2, rows: 2 };
    case 6: return { cols: 2, rows: 3 };
    case 9: return { cols: 3, rows: 3 };
  }
}

async function embedAnyImage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  doc: any,
  imagePath: string
) {
  const buf = fs.readFileSync(imagePath);
  const ext = path.extname(imagePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return doc.embedJpg(buf);
  if (ext === '.png') return doc.embedPng(buf);
  // WebP / BMP 通过 @napi-rs/canvas 转 PNG 后嵌入
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(buf);
  const canvas = createCanvas(img.width, img.height);
  try {
    canvas.getContext('2d').drawImage(img, 0, 0);
    return await doc.embedPng(canvas.toBuffer('image/png'));
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 身份证正反面 1:1 真实物理尺寸（85.6mm × 54mm）拼到单张 A4 PDF */
export async function composeIdCardToA4(options: IdCardComposeOptions): Promise<string> {
  if (!options.frontImagePath || !fs.existsSync(options.frontImagePath)) {
    throw new UserFacingError('找不到证件正面图片');
  }
  const outputPath = path.resolve((options.outputPath || '').trim());
  if (!options.outputPath || !options.outputPath.trim()) {
    throw new UserFacingError('请指定输出 PDF 路径');
  }

  const { PDFDocument, rgb } = await getPdfLib();
  const doc = await PDFDocument.create();
  const page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
  const scaleFactor = Math.max(0.8, Math.min(1.5, options.scaleFactor ?? 1));
  const cardW = ID_CARD_WIDTH_PT * scaleFactor;
  const cardH = ID_CARD_HEIGHT_PT * scaleFactor;
  const gapPt = Math.max(6, Math.min(40, options.gapMm ?? 18)) * MM_TO_PT;
  const drawBorder = options.drawBorder !== false;

  const frontImg = await embedAnyImage(doc, options.frontImagePath);
  const backImg = options.backImagePath && fs.existsSync(options.backImagePath)
    ? await embedAnyImage(doc, options.backImagePath)
    : null;

  const totalH = backImg ? cardH * 2 + gapPt : cardH;
  const startX = (A4_WIDTH_PT - cardW) / 2;
  const topY = (A4_HEIGHT_PT + totalH) / 2 - cardH;

  const frontFit = fitBoxCentered(frontImg.width, frontImg.height, startX, topY, cardW, cardH);
  page.drawImage(frontImg, frontFit);
  if (drawBorder) {
    page.drawRectangle({
      x: startX, y: topY, width: cardW, height: cardH,
      borderColor: rgb(0.65, 0.7, 0.75), borderWidth: 0.75, borderDashArray: [4, 3]
    });
  }

  if (backImg) {
    const backY = topY - cardH - gapPt;
    const backFit = fitBoxCentered(backImg.width, backImg.height, startX, backY, cardW, cardH);
    page.drawImage(backImg, backFit);
    if (drawBorder) {
      page.drawRectangle({
        x: startX, y: backY, width: cardW, height: cardH,
        borderColor: rgb(0.65, 0.7, 0.75), borderWidth: 0.75, borderDashArray: [4, 3]
      });
    }
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, await doc.save());
  return outputPath;
}

/** 发票 / 票据（PDF 或图片）按 1/2/4/6/9 宫格等比拼版至 A4 PDF */
export async function composeReceiptsGridToA4(options: ReceiptGridOptions): Promise<{ outputPath: string; itemCount: number; sheetCount: number }> {
  if (!Array.isArray(options.inputPaths) || options.inputPaths.length === 0) {
    throw new UserFacingError('请至少选择一个发票 PDF 或图片文件');
  }
  const outputPath = path.resolve((options.outputPath || '').trim());
  if (!options.outputPath || !options.outputPath.trim()) {
    throw new UserFacingError('请指定输出 PDF 路径');
  }

  const { PDFDocument, rgb } = await getPdfLib();
  const doc = await PDFDocument.create();
  const { cols, rows } = getReceiptGridLayout(options.perSheet);
  const marginPt = Math.max(4, Math.min(30, options.marginMm ?? 10)) * MM_TO_PT;
  const gapPt = Math.max(2, Math.min(20, options.gapMm ?? 6)) * MM_TO_PT;
  const cellW = (A4_WIDTH_PT - marginPt * 2 - gapPt * (cols - 1)) / cols;
  const cellH = (A4_HEIGHT_PT - marginPt * 2 - gapPt * (rows - 1)) / rows;
  const drawCutLines = options.drawCutLines !== false;

  // 展开所有输入项（PDF 每页作为一个独立票据单元，图片作为一个单元）
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items: { kind: 'pdf' | 'image'; width: number; height: number; asset: any }[] = [];
  for (const file of options.inputPaths) {
    if (!fs.existsSync(file)) throw new UserFacingError(`找不到文件：${file}`);
    const ext = path.extname(file).toLowerCase();
    if (ext === '.pdf') {
      const src = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: false });
      const embeddedPages = await doc.embedPages(src.getPages());
      for (const ep of embeddedPages) {
        items.push({ kind: 'pdf', width: ep.width, height: ep.height, asset: ep });
      }
    } else {
      const img = await embedAnyImage(doc, file);
      items.push({ kind: 'image', width: img.width, height: img.height, asset: img });
    }
  }

  if (items.length === 0) throw new UserFacingError('没有可拼版的票据页面');

  const sheetCount = Math.ceil(items.length / options.perSheet);
  for (let s = 0; s < sheetCount; s += 1) {
    const sheet = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    for (let slot = 0; slot < options.perSheet; slot += 1) {
      const idx = s * options.perSheet + slot;
      if (idx >= items.length) break;
      const item = items[idx];
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const cellX = marginPt + col * (cellW + gapPt);
      const cellY = A4_HEIGHT_PT - marginPt - (row + 1) * cellH - row * gapPt;
      const fit = fitBoxCentered(item.width, item.height, cellX, cellY, cellW, cellH);

      if (item.kind === 'pdf') sheet.drawPage(item.asset, fit);
      else sheet.drawImage(item.asset, fit);

      if (drawCutLines) {
        sheet.drawRectangle({
          x: cellX, y: cellY, width: cellW, height: cellH,
          borderColor: rgb(0.75, 0.78, 0.82), borderWidth: 0.5, borderDashArray: [3, 3]
        });
      }
    }
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, await doc.save());
  return { outputPath, itemCount: items.length, sheetCount };
}
