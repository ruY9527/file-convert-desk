/**
 * v3.5 阶段 1：PDF 页面尺寸统一（A4/Letter/A3/B5 等比居中缩放）与四边裁边（mm / %）。
 * 安全与正确性保证：
 * - 裁切仅修改 CropBox，不破坏原始内容流；裁切后剩余宽高必须 >= 20pt，否则明确报错且不输出；
 * - 尺寸统一使用 embedPage + 等比缩放居中，绝不拉伸变形；宽页可选择自动横放；
 * - 所有页码与边距在写入前完成校验（fail-fast），不会写出半成品文件。
 */
import * as fs from 'fs';
import * as path from 'path';
import { parsePageRanges } from './pdf-tools';
import { UserFacingError } from './errors';
import { MIN_REMAINING_PT, PT_PER_MM, STANDARD_PAGE_SIZES, StandardPageSize } from './pdf-page-sizes';

export { MIN_REMAINING_PT, PT_PER_MM, STANDARD_PAGE_SIZES };
export type { StandardPageSize };

export interface PdfCropOptions {
  unit: 'mm' | 'percent';
  top: number;
  right: number;
  bottom: number;
  left: number;
  applyTo: 'all' | 'odd' | 'even' | 'ranges';
  pageRanges?: string;
}

export interface PdfNormalizeOptions {
  targetSize?: StandardPageSize;
  /** 宽页自动横放、竖页竖放（以源页面 CropBox 宽高判断） */
  autoOrientation?: boolean;
  crop?: PdfCropOptions;
}

interface Box { x: number; y: number; width: number; height: number }

/** 校验并换算单边裁切值为 pt（mm 直接换算；percent 按页面对应维度百分比计算） */
function marginToPt(value: unknown, unit: PdfCropOptions['unit'], base: number, label: string): number {
  const num = typeof value === 'string' ? Number(value) : Number(value);
  if (!Number.isFinite(num) || num < 0) throw new UserFacingError(`裁切${label}必须是不小于 0 的数字`);
  if (unit === 'percent') {
    if (num >= 100) throw new UserFacingError(`裁切${label}百分比必须小于 100%`);
    return (base * num) / 100;
  }
  return num * PT_PER_MM;
}

/** 解析页码范围字符串为 1-based 页码列表（供裁切 applyTo 使用） */
export function resolveCropPages(
  crop: PdfCropOptions,
  pageCount: number
): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new UserFacingError('PDF 没有可处理的页面');
  const all = Array.from({ length: pageCount }, (_, i) => i + 1);
  if (crop.applyTo === 'all') return all;
  if (crop.applyTo === 'odd') return all.filter(p => p % 2 === 1);
  if (crop.applyTo === 'even') return all.filter(p => p % 2 === 0);
  if (crop.applyTo === 'ranges') {
    const raw = (crop.pageRanges || '').trim();
    if (!raw) throw new UserFacingError('按页码范围裁切时请填写页码范围，如 1-3, 5');
    return parsePageRanges(raw, pageCount);
  }
  throw new UserFacingError('裁切应用范围不合法');
}

/** 计算单页裁切后的新 CropBox；剩余宽高不足 20pt 时抛错 */
export function computeCroppedBox(
  box: Box,
  crop: PdfCropOptions,
  pageNumber: number
): Box {
  if (crop.unit !== 'mm' && crop.unit !== 'percent') throw new UserFacingError('裁切单位仅支持 mm 或 percent');
  const left = marginToPt(crop.left, crop.unit, box.width, '左边距');
  const right = marginToPt(crop.right, crop.unit, box.width, '右边距');
  const top = marginToPt(crop.top, crop.unit, box.height, '上边距');
  const bottom = marginToPt(crop.bottom, crop.unit, box.height, '下边距');
  const width = box.width - left - right;
  const height = box.height - top - bottom;
  if (width < MIN_REMAINING_PT) {
    throw new UserFacingError(`第 ${pageNumber} 页裁切后剩余宽度不足 ${MIN_REMAINING_PT}pt，请减小左右裁切值`);
  }
  if (height < MIN_REMAINING_PT) {
    throw new UserFacingError(`第 ${pageNumber} 页裁切后剩余高度不足 ${MIN_REMAINING_PT}pt，请减小上下裁切值`);
  }
  return { x: box.x + left, y: box.y + bottom, width, height };
}

/** 根据目标纸张与 autoOrientation 推导输出页面宽高（pt） */
export function resolveTargetDimensions(
  targetSize: StandardPageSize,
  autoOrientation: boolean,
  sourceWidth: number,
  sourceHeight: number
): [number, number] {
  const preset = STANDARD_PAGE_SIZES[targetSize];
  if (!preset) throw new UserFacingError('目标纸张尺寸仅支持 A4 / Letter / A3 / B5');
  const [shortSide, longSide] = [Math.min(preset[0], preset[1]), Math.max(preset[0], preset[1])];
  const landscape = autoOrientation === true && sourceWidth > sourceHeight;
  return landscape ? [longSide, shortSide] : [shortSide, longSide];
}

async function loadPdfForPageBox(inputPath: string) {
  if (!inputPath || !fs.existsSync(inputPath)) throw new UserFacingError(`找不到文件：${inputPath}`);
  const { PDFDocument } = await import('pdf-lib');
  try {
    return await PDFDocument.load(fs.readFileSync(inputPath));
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/encrypt|password/i.test(message)) {
      throw new UserFacingError('这个 PDF 有密码保护，暂不支持尺寸统一或裁边');
    }
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
}

/**
 * 统一页面尺寸与/或四边裁边，输出到 outputPath。
 * 同时指定两者时：先裁切 CropBox，再按裁切后的可见区域等比缩放居中到目标纸张。
 */
export async function normalizePdfPages(
  inputPath: string,
  outputPath: string,
  options: PdfNormalizeOptions = {}
): Promise<string> {
  if (!outputPath || !outputPath.trim()) throw new UserFacingError('缺少输出路径');
  const { targetSize, autoOrientation, crop } = options || {};
  if (targetSize === undefined && !crop) {
    throw new UserFacingError('请指定目标纸张尺寸或裁切边距');
  }
  if (targetSize !== undefined && !(targetSize in STANDARD_PAGE_SIZES)) {
    throw new UserFacingError('目标纸张尺寸仅支持 A4 / Letter / A3 / B5');
  }
  if (crop) {
    if (crop.unit !== 'mm' && crop.unit !== 'percent') throw new UserFacingError('裁切单位仅支持 mm 或 percent');
  }

  const doc = await loadPdfForPageBox(inputPath);
  const pageCount = doc.getPageCount();
  if (pageCount < 1) throw new UserFacingError('PDF 没有可处理的页面');

  // 先全部计算并校验，任一页失败则不写盘
  if (crop) {
    const targetPages = new Set(resolveCropPages(crop, pageCount));
    for (let i = 0; i < pageCount; i += 1) {
      const page = doc.getPage(i);
      if (!targetPages.has(i + 1)) continue;
      const next = computeCroppedBox(page.getCropBox(), crop, i + 1);
      page.setCropBox(next.x, next.y, next.width, next.height);
    }
  }

  let outputBytes: Uint8Array;
  if (targetSize) {
    const { PDFDocument } = await import('pdf-lib');
    const out = await PDFDocument.create();
    for (const page of doc.getPages()) {
      const box = page.getCropBox();
      const [targetW, targetH] = resolveTargetDimensions(
        targetSize, autoOrientation === true, box.width, box.height
      );
      const embedded = await out.embedPage(page, {
        left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height
      });
      const sheet = out.addPage([targetW, targetH]);
      // 等比缩放居中，绝不拉伸变形
      const scale = Math.min(targetW / embedded.width, targetH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;
      sheet.drawPage(embedded, {
        x: (targetW - drawW) / 2,
        y: (targetH - drawH) / 2,
        width: drawW,
        height: drawH
      });
    }
    outputBytes = await out.save();
  } else {
    outputBytes = await doc.save();
  }

  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  fs.writeFileSync(outputPath, outputBytes);
  return outputPath;
}
