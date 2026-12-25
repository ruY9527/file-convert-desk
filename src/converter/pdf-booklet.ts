/**
 * v3.7 阶段 1：PDF 双页对开切分（Spread Split）与骑马钉小册子（Booklet 2-up 拼版）。
 * 设计要点：
 * - 全程使用 pdf-lib 低层 embedPage + 裁剪框绘制，保留矢量清晰度，绝不转位图；
 * - 读取每页 /Rotate 旋转角度与 CropBox 可视宽高，先归一化为正立页面再切分/拼版；
 * - 对开切分支持横/竖切分、中缝比例 0.35~0.65、LTR/RTL 阅读序与首/尾页单页保留；
 * - 骑马钉拼版自动补齐 4 的倍数页并按标准装订序输出 M/2 张横向双页纸，支持左右装订。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';

export type SpreadDirection = 'horizontal' | 'vertical';
export type SpreadReadingOrder = 'ltr' | 'rtl';
export type BookletSheetSize = 'A4' | 'Letter';
export type BookletBinding = 'left' | 'right';

export const SPLIT_RATIO_MIN = 0.35;
export const SPLIT_RATIO_MAX = 0.65;
export const DEFAULT_SPLIT_RATIO = 0.5;

/** 横向双页纸尺寸（pt）：A4 横向 841.89×595.28 / Letter 横向 792×612 */
export const BOOKLET_SHEET_SIZES: Record<BookletSheetSize, [number, number]> = {
  A4: [841.89, 595.28],
  Letter: [792, 612]
};

export interface SplitSpreadOptions {
  inputPath: string;
  outputPath: string;
  /** 默认 horizontal（左右对开） */
  direction?: SpreadDirection;
  /** 中缝比例，默认 0.5，限制 0.35~0.65 */
  splitRatio?: number;
  /** 默认 ltr（右→左适合日文/竖排书籍） */
  readingOrder?: SpreadReadingOrder;
  /** 首页作为单页封面保留不切分 */
  keepFirstSingle?: boolean;
  /** 尾页作为单页封底保留不切分 */
  keepLastSingle?: boolean;
}

export interface BookletImposeOptions {
  inputPath: string;
  outputPath: string;
  /** 默认横向 A4 */
  sheetSize?: BookletSheetSize;
  /** 默认左侧装订 */
  binding?: BookletBinding;
}

export interface PageBox {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

export interface SpreadSegment {
  /** 输出顺序（0-based） */
  order: number;
  /** 源页（1-based） */
  pageNumber: number;
  /** 是否整页未切分（封面/封底单页保留） */
  single: boolean;
  /** 在归一化正立页面坐标系内的裁剪框 */
  box: PageBox;
}

export interface SpreadLayoutOptions {
  direction?: SpreadDirection;
  splitRatio?: number;
  readingOrder?: SpreadReadingOrder;
  keepFirstSingle?: boolean;
  keepLastSingle?: boolean;
}

export interface BookletSheet {
  /** 左半页页码（1-based），null 表示空白填充页 */
  left: number | null;
  /** 右半页页码（1-based），null 表示空白填充页 */
  right: number | null;
}

type Rotation = 0 | 90 | 180 | 270;

export function normalizeRotation(angle: number): Rotation {
  const raw = Number.isFinite(angle) ? Math.round(angle / 90) * 90 : 0;
  const mod = ((raw % 360) + 360) % 360;
  return mod as Rotation;
}

/** 计算页面在显示状态下的可视宽高（旋转 90/270 时交换宽高） */
export function getVisiblePageSize(width: number, height: number, rotation: number): [number, number] {
  const rot = normalizeRotation(rotation);
  return rot === 90 || rot === 270 ? [height, width] : [width, height];
}

export function validateSplitRatio(ratio: number | undefined): number {
  const value = ratio === undefined ? DEFAULT_SPLIT_RATIO : ratio;
  if (typeof value !== 'number' || !Number.isFinite(value)
    || value < SPLIT_RATIO_MIN || value > SPLIT_RATIO_MAX) {
    throw new UserFacingError(`中缝比例需在 ${SPLIT_RATIO_MIN}~${SPLIT_RATIO_MAX} 之间`);
  }
  return value;
}

function validateLayoutOptions(options: SpreadLayoutOptions): {
  direction: SpreadDirection;
  ratio: number;
  readingOrder: SpreadReadingOrder;
  keepFirst: boolean;
  keepLast: boolean;
} {
  const direction = options.direction ?? 'horizontal';
  if (direction !== 'horizontal' && direction !== 'vertical') {
    throw new UserFacingError('切分方向仅支持 horizontal（左右对开）或 vertical（上下对开）');
  }
  const readingOrder = options.readingOrder ?? 'ltr';
  if (readingOrder !== 'ltr' && readingOrder !== 'rtl') {
    throw new UserFacingError('阅读顺序仅支持 ltr 或 rtl');
  }
  return {
    direction,
    ratio: validateSplitRatio(options.splitRatio),
    readingOrder,
    keepFirst: options.keepFirstSingle === true,
    keepLast: options.keepLastSingle === true
  };
}

/**
 * 纯函数：根据每页正立后的可视尺寸计算对开切分后的输出片段顺序与裁剪框。
 * splitRatio 为左侧（水平切分）或上侧（垂直切分）所占比例，默认 0.5。
 */
export function computeSpreadSegments(
  pageSizes: Array<{ width: number; height: number }>,
  options: SpreadLayoutOptions = {}
): SpreadSegment[] {
  if (!Array.isArray(pageSizes) || pageSizes.length === 0) {
    throw new UserFacingError('PDF 没有可处理的页面');
  }
  const { direction, ratio, readingOrder, keepFirst, keepLast } = validateLayoutOptions(options);
  const segments: SpreadSegment[] = [];
  pageSizes.forEach((size, index) => {
    if (!size || !(size.width > 0) || !(size.height > 0)) {
      throw new UserFacingError(`第 ${index + 1} 页尺寸异常，无法切分`);
    }
    const pageNumber = index + 1;
    const isFirst = index === 0;
    const isLast = index === pageSizes.length - 1;
    if ((isFirst && keepFirst) || (isLast && keepLast)) {
      segments.push({
        order: segments.length,
        pageNumber,
        single: true,
        box: { left: 0, bottom: 0, right: size.width, top: size.height }
      });
      return;
    }
    if (direction === 'horizontal') {
      const splitX = size.width * ratio;
      const leftPart: PageBox = { left: 0, bottom: 0, right: splitX, top: size.height };
      const rightPart: PageBox = { left: splitX, bottom: 0, right: size.width, top: size.height };
      const ordered = readingOrder === 'ltr' ? [leftPart, rightPart] : [rightPart, leftPart];
      for (const box of ordered) {
        segments.push({ order: segments.length, pageNumber, single: false, box });
      }
    } else {
      // 从上到下：上侧占 splitRatio，下侧占 1 - splitRatio
      const topHeight = size.height * ratio;
      const splitY = size.height - topHeight;
      const topPart: PageBox = { left: 0, bottom: splitY, right: size.width, top: size.height };
      const bottomPart: PageBox = { left: 0, bottom: 0, right: size.width, top: splitY };
      const ordered = readingOrder === 'ltr' ? [topPart, bottomPart] : [bottomPart, topPart];
      for (const box of ordered) {
        segments.push({ order: segments.length, pageNumber, single: false, box });
      }
    }
  });
  return segments;
}

/** 骑马钉所需补齐后的总页数（4 的倍数，至少 4 页） */
export function computeBookletPaddedCount(pageCount: number): number {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new UserFacingError('PDF 没有可处理的页面');
  }
  return Math.ceil(pageCount / 4) * 4;
}

/**
 * 纯函数：生成骑马钉拼版每张双页面（正面/背面交替）左右槽位页码表。
 * M=8 左侧装订：[8,1], [2,7], [6,3], [4,5]；超出原页数的槽位为 null（空白页）。
 */
export function computeBookletSheets(
  pageCount: number,
  binding: BookletBinding = 'left'
): BookletSheet[] {
  if (binding !== 'left' && binding !== 'right') {
    throw new UserFacingError('装订边仅支持 left 或 right');
  }
  const total = computeBookletPaddedCount(pageCount);
  const sheets: BookletSheet[] = [];
  const slot = (n: number): number | null => (n >= 1 && n <= pageCount ? n : null);
  for (let k = 0; k < total / 4; k += 1) {
    const frontHigh = total - 2 * k;
    const frontLow = 1 + 2 * k;
    const backLow = 2 + 2 * k;
    const backHigh = total - 1 - 2 * k;
    if (binding === 'left') {
      sheets.push({ left: slot(frontHigh), right: slot(frontLow) });
      sheets.push({ left: slot(backLow), right: slot(backHigh) });
    } else {
      sheets.push({ left: slot(frontLow), right: slot(frontHigh) });
      sheets.push({ left: slot(backHigh), right: slot(backLow) });
    }
  }
  return sheets;
}

interface PdfLibModule {
  PDFDocument: typeof import('pdf-lib').PDFDocument;
  degrees: typeof import('pdf-lib').degrees;
}

async function loadPdfLib(): Promise<PdfLibModule> {
  const mod = await import('pdf-lib');
  return { PDFDocument: mod.PDFDocument, degrees: mod.degrees };
}

async function loadSourcePdf(inputPath: string): Promise<import('pdf-lib').PDFDocument> {
  if (!inputPath || typeof inputPath !== 'string' || !inputPath.trim()) {
    throw new UserFacingError('缺少输入 PDF 路径');
  }
  if (!fs.existsSync(inputPath)) throw new UserFacingError(`找不到文件：${inputPath}`);
  const { PDFDocument } = await loadPdfLib();
  try {
    return await PDFDocument.load(fs.readFileSync(inputPath), { ignoreEncryption: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/encrypt|password/i.test(message)) {
      throw new UserFacingError('这个 PDF 有密码保护，请先解锁后再使用对开切分或小册子拼版');
    }
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
}

/**
 * 将源 PDF 每页归一化为正立页面（应用 /Rotate 与 CropBox），输出到临时内存文档。
 * 后续切分/拼版均从归一化页面裁剪，确保旋转页面按用户看到的方向正确切分。
 */
async function buildUprightDocument(
  src: import('pdf-lib').PDFDocument
): Promise<import('pdf-lib').PDFDocument> {
  const { PDFDocument, degrees } = await loadPdfLib();
  const upright = await PDFDocument.create();
  const pages = src.getPages();
  if (pages.length === 0) throw new UserFacingError('PDF 没有可处理的页面');
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const box = page.getCropBox();
    const width = box.width;
    const height = box.height;
    if (!(width > 0) || !(height > 0)) {
      throw new UserFacingError(`第 ${i + 1} 页尺寸异常，无法处理`);
    }
    const rot = normalizeRotation(page.getRotation().angle);
    const [visibleW, visibleH] = getVisiblePageSize(width, height, rot);
    const embedded = await upright.embedPage(page, {
      left: box.x,
      bottom: box.y,
      right: box.x + width,
      top: box.y + height
    });
    const outPage = upright.addPage([visibleW, visibleH]);
    if (rot === 0) {
      outPage.drawPage(embedded, { x: 0, y: 0, width, height });
    } else if (rot === 90) {
      // 顺时针 90° 显示：逆向旋转 -90° 并平移对齐到正立页面
      outPage.drawPage(embedded, { x: 0, y: visibleH, width, height, rotate: degrees(-90) });
    } else if (rot === 180) {
      outPage.drawPage(embedded, { x: visibleW, y: visibleH, width, height, rotate: degrees(180) });
    } else {
      outPage.drawPage(embedded, { x: visibleW, y: 0, width, height, rotate: degrees(90) });
    }
  }
  return upright;
}

/**
 * 扫描书籍对开切分：把每页双页摊开内容按中缝切为两张单页（或保留首/尾单页）。
 * 返回输出 PDF 路径。
 */
export async function splitPdfSpreads(options: SplitSpreadOptions): Promise<string> {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少对开切分参数');
  const { inputPath, outputPath } = options;
  if (!outputPath || typeof outputPath !== 'string' || !outputPath.trim()) {
    throw new UserFacingError('缺少输出路径');
  }
  // 先校验布局参数，避免读取大文件后才发现参数错误
  validateLayoutOptions(options);
  const src = await loadSourcePdf(inputPath);
  const { PDFDocument } = await loadPdfLib();
  const upright = await buildUprightDocument(src);
  const pageSizes = upright.getPages().map(page => {
    const size = page.getSize();
    return { width: size.width, height: size.height };
  });
  const segments = computeSpreadSegments(pageSizes, {
    direction: options.direction,
    splitRatio: options.splitRatio,
    readingOrder: options.readingOrder,
    keepFirstSingle: options.keepFirstSingle,
    keepLastSingle: options.keepLastSingle
  });
  const out = await PDFDocument.create();
  for (const segment of segments) {
    const sourcePage = upright.getPage(segment.pageNumber - 1);
    const { left, bottom, right, top } = segment.box;
    const width = right - left;
    const height = top - bottom;
    const embedded = await out.embedPage(sourcePage, { left, bottom, right, top });
    const outPage = out.addPage([width, height]);
    outPage.drawPage(embedded, { x: 0, y: 0, width, height });
  }
  const bytes = await out.save();
  const resolved = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, bytes);
  return outputPath;
}

export function validateBookletOptions(options: BookletImposeOptions): {
  sheetSize: BookletSheetSize;
  binding: BookletBinding;
} {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少小册子拼版参数');
  if (!options.outputPath || typeof options.outputPath !== 'string' || !options.outputPath.trim()) {
    throw new UserFacingError('缺少输出路径');
  }
  const sheetSize = options.sheetSize ?? 'A4';
  if (sheetSize !== 'A4' && sheetSize !== 'Letter') {
    throw new UserFacingError('小册子纸张仅支持 A4 或 Letter');
  }
  const binding = options.binding ?? 'left';
  if (binding !== 'left' && binding !== 'right') {
    throw new UserFacingError('装订边仅支持 left（左侧）或 right（右侧）');
  }
  return { sheetSize, binding };
}

/**
 * 骑马钉小册子 2-up 拼版：自动补齐 4 的倍数页，输出 M/2 张横向双页纸，适合双面打印对折成册。
 */
export async function imposeBooklet(options: BookletImposeOptions): Promise<string> {
  const { sheetSize, binding } = validateBookletOptions(options);
  const src = await loadSourcePdf(options.inputPath);
  const { PDFDocument } = await loadPdfLib();
  const pageCount = src.getPageCount();
  if (pageCount < 1) throw new UserFacingError('PDF 没有可处理的页面');
  const sheets = computeBookletSheets(pageCount, binding);
  const upright = await buildUprightDocument(src);
  const [sheetW, sheetH] = BOOKLET_SHEET_SIZES[sheetSize];
  const slotW = sheetW / 2;
  const out = await PDFDocument.create();

  const drawSlot = async (
    sheet: import('pdf-lib').PDFPage,
    pageNumber: number | null,
    slotX: number
  ): Promise<void> => {
    if (pageNumber === null) return;
    const sourcePage = upright.getPage(pageNumber - 1);
    const size = sourcePage.getSize();
    const embedded = await out.embedPage(sourcePage, {
      left: 0,
      bottom: 0,
      right: size.width,
      top: size.height
    });
    const scale = Math.min(slotW / embedded.width, sheetH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;
    sheet.drawPage(embedded, {
      x: slotX + (slotW - drawW) / 2,
      y: (sheetH - drawH) / 2,
      width: drawW,
      height: drawH
    });
  };

  for (const spread of sheets) {
    const sheet = out.addPage([sheetW, sheetH]);
    await drawSlot(sheet, spread.left, 0);
    await drawSlot(sheet, spread.right, slotW);
  }
  const bytes = await out.save();
  const resolved = path.resolve(options.outputPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, bytes);
  return options.outputPath;
}
