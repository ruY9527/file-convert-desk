import * as fs from 'fs';
import * as path from 'path';
import type { PDFDocument } from 'pdf-lib';

let pdfLibPromise: Promise<typeof import('pdf-lib')> | null = null;
/** 按需加载 pdf-lib 并缓存，避免冷启动阶段解析 PDF 库 */
async function getPdfLib(): Promise<typeof import('pdf-lib')> {
  if (!pdfLibPromise) pdfLibPromise = import('pdf-lib');
  return pdfLibPromise;
}
import { EncryptPdfOptions, PageSpec, PdfMetadata, PdfSplitMode, PdfWatermarkOptions } from '../types';
import { UserFacingError } from './errors';
import { PdfPasswordError, classifyPdfPasswordError } from './pdf-password';
import { loadPdfJs } from './dynamic-import';
import { ensureCanvasGlobals } from './canvas-env';

/**
 * 解析页码范围（1-based），如 "1-3, 5, 8-10"。
 * 自动校验越界、非法片段、去重并升序返回。
 */
export function parsePageRanges(input: string, totalPages: number): number[] {
  if (totalPages <= 0) throw new UserFacingError('PDF 没有可处理的页面');
  const trimmed = (input || '').trim();
  if (!trimmed) return Array.from({ length: totalPages }, (_, i) => i + 1);

  const pages = new Set<number>();
  for (const rawPart of trimmed.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start < 1 || end > totalPages || start > end) {
        throw new UserFacingError(`页码范围 "${part}" 超出 1-${totalPages} 或起止颠倒`);
      }
      for (let p = start; p <= end; p += 1) pages.add(p);
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p < 1 || p > totalPages) throw new UserFacingError(`页码 ${p} 超出 1-${totalPages}`);
      pages.add(p);
    } else {
      throw new UserFacingError(`无法识别的页码 "${part}"，请使用 1-3, 5, 8-10 这样的格式`);
    }
  }
  if (pages.size === 0) throw new UserFacingError('没有指定任何有效页码');
  return Array.from(pages).sort((a, b) => a - b);
}

/** 读取 PDF 字节并做基础合法性校验（加密 PDF 给出友好提示） */
async function loadPdf(filePath: string, password?: string): Promise<PDFDocument> {
  void password; // pdf-lib 不解密加密内容；加密 PDF 统一给出友好引导
  if (!fs.existsSync(filePath)) throw new UserFacingError(`找不到文件：${filePath}`);
  const bytes = fs.readFileSync(filePath);
  try {
    const { PDFDocument } = await getPdfLib();
    return await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/encrypt|password/i.test(message)) {
      throw new UserFacingError('这个 PDF 有密码保护，请先在阅读器中解锁后再使用 PDF 工具箱');
    }
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
}

/** 合并选项：v3.5 起支持按输入文件名自动生成一级书签 */
export interface MergePdfsOptions {
  autoBookmarks?: boolean;
}

/** 合并多个 PDF 为单个合法 PDF（保持原始顺序）；autoBookmarks 时按文件名生成一级书签 */
export async function mergePdfs(
  inputPaths: string[],
  outputPath: string,
  options?: MergePdfsOptions
): Promise<string> {
  if (!Array.isArray(inputPaths) || inputPaths.length === 0) {
    throw new UserFacingError('请至少添加一个 PDF 文件');
  }
  const { PDFDocument } = await getPdfLib();
  const merged = await PDFDocument.create();
  const autoBookmarks = options?.autoBookmarks === true;
  const startPages: { title: string; page: number }[] = [];
  for (const inputPath of inputPaths) {
    const source = await loadPdf(inputPath);
    const startPage = merged.getPageCount() + 1;
    const copied = await merged.copyPages(source, source.getPageIndices());
    copied.forEach(page => merged.addPage(page));
    if (copied.length > 0) {
      startPages.push({
        title: path.basename(inputPath, path.extname(inputPath)).trim() || path.basename(inputPath),
        page: startPage
      });
    }
  }
  if (autoBookmarks && startPages.length > 0) {
    const { applyPdfBookmarks } = await import('./pdf-bookmarks');
    await applyPdfBookmarks(merged, startPages);
  }
  const bytes = autoBookmarks ? await merged.save({ useObjectStreams: false }) : await merged.save();
  fs.writeFileSync(outputPath, bytes);
  return outputPath;
}

/** 将指定页码（1-based）复制到目标文档 */
async function copySelectedPages(source: PDFDocument, pages1Based: number[], target: PDFDocument): Promise<void> {
  const indices = pages1Based.map(p => p - 1);
  const copied = await target.copyPages(source, indices);
  copied.forEach(page => target.addPage(page));
}

/**
 * PDF 拆分/提取页面。
 * - extract-single：把所选页码合并为一个 PDF；
 * - split-multiple：按原始输入片段逐个导出，若只指定单段则按每页拆分。
 */
export async function splitPdf(
  inputPath: string,
  rangeInput: string,
  outputDir: string,
  mode: PdfSplitMode = 'extract-single'
): Promise<string[]> {
  const source = await loadPdf(inputPath);
  const totalPages = source.getPageCount();
  const selected = parsePageRanges(rangeInput, totalPages);
  const base = path.basename(inputPath, path.extname(inputPath));
  fs.mkdirSync(outputDir, { recursive: true });
  const { PDFDocument } = await getPdfLib();

  if (mode === 'extract-single') {
    const target = await PDFDocument.create();
    await copySelectedPages(source, selected, target);
    const out = path.join(outputDir, `${base}-pages.pdf`);
    fs.writeFileSync(out, await target.save());
    return [out];
  }

  const outputs: string[] = [];
  const segments = (rangeInput || '').trim()
    ? rangeInput.split(',').map(s => s.trim()).filter(Boolean)
    : [];

  const groups: number[][] = segments.length > 1
    ? segments.map(seg => parsePageRanges(seg, totalPages))
    : selected.map(p => [p]);

  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i];
    const target = await PDFDocument.create();
    await copySelectedPages(source, group, target);
    const label = group.length === 1
      ? `p${group[0]}`
      : `p${group[0]}-${group[group.length - 1]}`;
    const out = path.join(outputDir, `${base}-${label}-${String(i + 1).padStart(2, '0')}.pdf`);
    fs.writeFileSync(out, await target.save());
    outputs.push(out);
  }
  return outputs;
}

function hexToRgb(hex: string, rgb: (r: number, g: number, b: number) => any) {
  const clean = (hex || '#808080').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return rgb(0.5, 0.5, 0.5);
  return rgb(((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255);
}

/**
 * 添加文字水印。
 * - 若提供 renderPng（主进程用 Chromium 渲染透明 PNG，原生支持中文），走 embedPng 叠加；
 * - 否则退化为 pdf-lib 标准字体 Helvetica（适合英文/数字水印），零字体授权与体积风险。
 */
export async function addWatermark(
  inputPath: string,
  outputPath: string,
  options: PdfWatermarkOptions,
  renderPng?: (text: string, options: PdfWatermarkOptions) => Promise<Buffer>
): Promise<string> {
  const doc = await loadPdf(inputPath);
  const { degrees, rgb, StandardFonts } = await getPdfLib();
  const text = (options.text || '').trim();
  if (!text) throw new UserFacingError('请输入水印文字');
  const fontSize = options.fontSize ?? 36;
  const opacity = Math.max(0.05, Math.min(1, options.opacity ?? 0.25));
  const color = hexToRgb(options.color || '#808080', rgb);
  const angle = options.rotate ?? 30;
  const layout = options.layout ?? 'center';

  let pngBytes: Buffer | undefined;
  if (renderPng) {
    pngBytes = await renderPng(text, options);
  }

  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    if (pngBytes) {
      const image = await doc.embedPng(pngBytes);
      const scaled = image.scaleToFit(width * 0.9, height * 0.9);
      if (layout === 'tile') {
        for (let y = 0; y < height; y += scaled.height * 1.6) {
          for (let x = 0; x < width; x += scaled.width * 1.6) {
            page.drawImage(image, { x, y, width: scaled.width, height: scaled.height, opacity, rotate: degrees(angle) });
          }
        }
      } else {
        page.drawImage(image, {
          x: (width - scaled.width) / 2,
          y: (height - scaled.height) / 2,
          width: scaled.width,
          height: scaled.height,
          opacity,
          rotate: degrees(angle)
        });
      }
    } else {
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const textWidth = font.widthOfTextAtSize(text, fontSize);
      const drawAt = (x: number, y: number) =>
        page.drawText(text, { x, y, size: fontSize, font, color, opacity, rotate: degrees(angle) });
      if (layout === 'tile') {
        const stepX = Math.max(textWidth + 60, width / 2);
        const stepY = Math.max(fontSize * 4, height / 3);
        for (let y = 0; y < height; y += stepY) {
          for (let x = 0; x < width; x += stepX) drawAt(x, y);
        }
      } else {
        drawAt(Math.max(0, (width - textWidth) / 2), height / 2);
      }
    }
  }
  fs.writeFileSync(outputPath, await doc.save());
  return outputPath;
}

/* ========== v2.1 阶段 3：元数据读写/隐私清空与按一级书签拆分 ========== */

/** 读取 PDF 标准元数据字段 */
export async function getPdfMetadata(filePath: string, password?: string): Promise<PdfMetadata> {
  const doc = await loadPdf(filePath, password);
  return {
    title: doc.getTitle() || undefined,
    author: doc.getAuthor() || undefined,
    subject: doc.getSubject() || undefined,
    keywords: doc.getKeywords() ? doc.getKeywords()!.split(/[,;\s]+/).map(k => k.trim()).filter(Boolean) : undefined,
    creator: doc.getCreator() || undefined,
    producer: doc.getProducer() || undefined,
    creationDate: doc.getCreationDate() || undefined,
    modDate: doc.getModificationDate() || undefined
  };
}

/** 更新指定元数据字段；未提供的字段保留原值 */
export async function updatePdfMetadata(
  filePath: string,
  outputPath: string,
  metadata: PdfMetadata,
  password?: string
): Promise<string> {
  const doc = await loadPdf(filePath, password);
  if (metadata.title !== undefined) doc.setTitle(metadata.title);
  if (metadata.author !== undefined) doc.setAuthor(metadata.author);
  if (metadata.subject !== undefined) doc.setSubject(metadata.subject);
  if (metadata.keywords !== undefined) doc.setKeywords(metadata.keywords);
  if (metadata.creator !== undefined) doc.setCreator(metadata.creator);
  if (metadata.producer !== undefined) doc.setProducer(metadata.producer);
  if (metadata.creationDate !== undefined) doc.setCreationDate(metadata.creationDate);
  if (metadata.modDate !== undefined) doc.setModificationDate(metadata.modDate);
  fs.writeFileSync(outputPath, await doc.save());
  return outputPath;
}

/** 隐私清空：移除全部标准元信息并重置时间戳 */
export async function stripPdfMetadata(
  filePath: string,
  outputPath: string,
  password?: string
): Promise<string> {
  return updatePdfMetadata(filePath, outputPath, {
    title: '', author: '', subject: '', keywords: [], creator: '', producer: '',
    creationDate: new Date(0), modDate: new Date(0)
  }, password);
}

/** 清洗书签标题为合法文件名，并保留序号前缀 */
export function sanitizeOutlineFilename(title: string, chapterNumber: number): string {
  const clean = (title || '未命名章节')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return `${String(chapterNumber).padStart(2, '0')}-${clean || '未命名章节'}.pdf`;
}

export interface OutlineChapter {
  title: string;
  startPage: number;
  endPage: number;
}

/** 基于 pdfjs-dist getOutline() 解析一级书签的 [startPage, endPage] 区间（0-based） */
export async function readOutlineChapters(filePath: string, password?: string): Promise<{
  numPages: number;
  chapters: OutlineChapter[];
}> {
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdfjsLib = await loadPdfJs();
  const pdf = await pdfjsLib.getDocument({ data, password }).promise;
  try {
    const numPages: number = pdf.numPages;
    const outline = await pdf.getOutline();
    const raw = Array.isArray(outline) ? outline : [];
    const chapters: { title: string; startPage: number }[] = [];

    for (const item of raw) {
      try {
        if (!item || !item.dest || typeof item.title !== 'string') continue;
        const dest = Array.isArray(item.dest)
          ? item.dest
          : await pdf.getDestination(item.dest as string);
        if (!dest || !dest[0]) continue;
        const pageIndex: number = await pdf.getPageIndex(dest[0]);
        if (Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < numPages) {
          chapters.push({ title: item.title, startPage: pageIndex });
        }
      } catch {
        // 逐项容错：跳过无法解析的书签目标
      }
    }

    chapters.sort((a, b) => a.startPage - b.startPage);
    const unique = chapters.filter((c, i) => i === 0 || c.startPage > chapters[i - 1].startPage);
    const result: OutlineChapter[] = unique.map((c, i) => ({
      title: c.title,
      startPage: c.startPage,
      endPage: i + 1 < unique.length ? unique[i + 1].startPage - 1 : numPages - 1
    }));
    return { numPages, chapters: result };
  } finally {
    await pdf.destroy();
  }
}

/** 按一级书签章节拆分 PDF，输出命名合法且可正常打开的独立 PDF 列表 */
export async function splitPdfByOutline(
  filePath: string,
  outputDir: string,
  password?: string
): Promise<string[]> {
  const { chapters } = await readOutlineChapters(filePath, password);
  if (chapters.length === 0) {
    throw new UserFacingError('这个 PDF 没有可解析的书签，请改用「按页码范围拆分」');
  }
  const source = await loadPdf(filePath, password);
  fs.mkdirSync(outputDir, { recursive: true });
  const outputs: string[] = [];
  const { PDFDocument } = await getPdfLib();
  for (let i = 0; i < chapters.length; i += 1) {
    const chapter = chapters[i];
    const target = await PDFDocument.create();
    const indices: number[] = [];
    for (let p = chapter.startPage; p <= chapter.endPage; p += 1) indices.push(p);
    const copied = await target.copyPages(source, indices);
    copied.forEach(page => target.addPage(page));
    const out = path.join(outputDir, sanitizeOutlineFilename(chapter.title, i + 1));
    fs.writeFileSync(out, await target.save());
    outputs.push(out);
  }
  return outputs;
}

/* ========== v2.2 阶段 2：页面可视化整理与加密/去密码 ========== */

/**
 * PDF 页面整理：按 pages 顺序重排、叠加旋转、删除页。
 * - 过滤 deleted === true；全删时友好报错
 * - 校验 sourceIndex 越界
 * - 叠加旋转：page.setRotation(degrees((origAngle + spec.rotation) % 360))
 */
export async function organizePdf(
  inputPath: string,
  outputPath: string,
  pages: PageSpec[],
  password?: string
): Promise<string> {
  const source = await loadPdf(inputPath, password);
  const total = source.getPageCount();
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new UserFacingError('没有可导出的页面，请至少保留一页');
  }
  const kept = pages.filter(spec => !spec.deleted);
  if (kept.length === 0) {
    throw new UserFacingError('不能删除全部页面，请至少保留一页');
  }
  for (const spec of kept) {
    if (!Number.isInteger(spec.sourceIndex) || spec.sourceIndex < 0 || spec.sourceIndex >= total) {
      throw new UserFacingError(`页码 ${spec.sourceIndex + 1} 超出 1-${total}`);
    }
    if (![0, 90, 180, 270].includes(spec.rotation)) {
      throw new UserFacingError('旋转角度仅支持 0 / 90 / 180 / 270');
    }
  }

  const { PDFDocument, degrees } = await getPdfLib();
  const target = await PDFDocument.create();
  const indices = kept.map(spec => spec.sourceIndex);
  const copied = await target.copyPages(source, indices);
  copied.forEach((page, i) => {
    const origAngle = source.getPage(indices[i]).getRotation().angle;
    const rotation = (origAngle + kept[i].rotation) % 360;
    page.setRotation(degrees(rotation));
    target.addPage(page);
  });
  fs.writeFileSync(outputPath, await target.save());
  return outputPath;
}

/** 密码错误分类：兼容 pdf-lib-with-encrypt 的异常文案 */
function classifyEncryptPasswordError(error: unknown): 'PASSWORD_INCORRECT' | 'PASSWORD_REQUIRED' | null {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/password incorrect|incorrect password|invalid password|密码不正确/i.test(message)) {
    return 'PASSWORD_INCORRECT';
  }
  if (/is encrypted|password required|需要密码|有密码保护/i.test(message)) {
    return 'PASSWORD_REQUIRED';
  }
  return null;
}

/**
 * 设置打开密码导出加密 PDF（纯 JS、零原生编译的 pdf-lib-with-encrypt）。
 * 密码仅在本函数内存中传递，绝不写入日志、历史记录或配置文件。
 */
export async function encryptPdf(
  inputPath: string,
  outputPath: string,
  userPassword: string,
  options?: EncryptPdfOptions
): Promise<string> {
  const password = (userPassword || '').trim();
  if (!password) throw new UserFacingError('请设置打开密码');
  if (!fs.existsSync(inputPath)) throw new UserFacingError(`找不到文件：${inputPath}`);
  const { PDFDocument: SecuredPDFDocument } = await import('pdf-lib-with-encrypt');
  const bytes = fs.readFileSync(inputPath);
  let doc: any;
  try {
    doc = await SecuredPDFDocument.load(bytes);
  } catch (error) {
    if (classifyEncryptPasswordError(error)) {
      throw new UserFacingError('源文件已加密，请先移除原密码再重新设置');
    }
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
  await doc.encrypt({
    userPassword: password,
    ownerPassword: options?.ownerPassword || password
  });
  fs.writeFileSync(outputPath, await doc.save());
  return outputPath;
}

/**
 * 校验当前密码并另存为无密码 PDF；密码错误返回结构化错误 PASSWORD_INCORRECT。
 * 密码仅在本函数内存中传递，绝不写入日志、历史记录或配置文件。
 */
export async function decryptPdf(
  inputPath: string,
  outputPath: string,
  password: string
): Promise<string> {
  const pwd = (password || '').trim();
  if (!pwd) throw new PdfPasswordError('PASSWORD_REQUIRED');
  if (!fs.existsSync(inputPath)) throw new UserFacingError(`找不到文件：${inputPath}`);
  const { PDFDocument: SecuredPDFDocument } = await import('pdf-lib-with-encrypt');
  const bytes = fs.readFileSync(inputPath);
  let doc: any;
  try {
    doc = await SecuredPDFDocument.load(bytes, { password: pwd });
  } catch (error) {
    const code = classifyEncryptPasswordError(error);
    if (code) throw new PdfPasswordError(code);
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
  // 不调用 encrypt，save 即为无密码版本
  fs.writeFileSync(outputPath, await doc.save());
  return outputPath;
}

/* ========== v2.3 阶段 3：PDF 办公进阶小工具 ========== */

/** 空白页判定阈值：非近白像素占比低于该值即视为疑似空白页 */
export const BLANK_PAGE_PIXEL_RATIO = 0.005;

/**
 * 低分辨率抽样检测疑似空白页（返回 1-based 页码列表）。
 * 仅标记「疑似」，必须由用户在 PdfOrganizer 中确认后才删除。
 */
export async function detectBlankPages(
  filePath: string,
  options?: { password?: string; threshold?: number; scale?: number }
): Promise<number[]> {
  if (!fs.existsSync(filePath)) throw new UserFacingError(`找不到文件：${filePath}`);
  const threshold = options?.threshold ?? BLANK_PAGE_PIXEL_RATIO;
  const scale = options?.scale ?? 0.25;
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdfjsLib = await loadPdfJs();
  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data, password: options?.password }).promise;
  } catch (error) {
    if (classifyPdfPasswordError(error)) throw new PdfPasswordError('PASSWORD_REQUIRED');
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
  const blank: number[] = [];
  try {
    const { createCanvas } = await ensureCanvasGlobals();
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      const width = Math.max(1, Math.round(viewport.width));
      const height = Math.max(1, Math.round(viewport.height));
      const canvas = createCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      await page.render({ canvasContext: ctx as any, viewport }).promise;
      const pixels = ctx.getImageData(0, 0, width, height).data;
      let nonWhite = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] < 245 || pixels[i + 1] < 245 || pixels[i + 2] < 245) nonWhite++;
      }
      const total = width * height;
      if (total > 0 && nonWhite / total < threshold) blank.push(pageNumber);
    }
  } finally {
    await pdf.destroy();
  }
  return blank;
}

/** 现有 PDF 直接叠加页码参数 */
export interface AddPageNumbersOptions {
  position?: 'bottom-center' | 'bottom-right' | 'top-right';
  startNumber?: number;
  skipFirstPage?: boolean;
  format?: '1' | '1 / N' | 'Page 1';
  fontSize?: number;
  margin?: number;
  password?: string;
}

/** 在已有 PDF 上叠加页码（纯 pdf-lib，零字体授权风险） */
export async function addPageNumbersToPdf(
  inputPath: string,
  outputPath: string,
  options: AddPageNumbersOptions = {}
): Promise<string> {
  if (!fs.existsSync(inputPath)) throw new UserFacingError(`找不到文件：${inputPath}`);
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib-with-encrypt');
  let doc: any;
  try {
    doc = await PDFDocument.load(fs.readFileSync(inputPath), options.password ? { password: options.password } : undefined);
  } catch {
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const fontSize = options.fontSize ?? 10;
  const margin = options.margin ?? 20;
  const start = options.startNumber ?? 1;
  const position = options.position ?? 'bottom-center';
  const fmt = options.format ?? '1';
  const total = pages.length;

  pages.forEach((page: any, index: number) => {
    if (options.skipFirstPage && index === 0) return;
    const num = start + index;
    const label = fmt === '1 / N' ? `${num} / ${total}`
      : fmt === 'Page 1' ? `Page ${num}`
      : String(num);
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(label, fontSize);
    const x = position === 'bottom-right' || position === 'top-right'
      ? width - margin - textWidth
      : (width - textWidth) / 2;
    const y = position === 'top-right' ? height - margin - fontSize : margin;
    page.drawText(label, { x, y, size: fontSize, font, color: rgb(0.2, 0.2, 0.2) });
  });

  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  fs.writeFileSync(outputPath, await doc.save());
  return outputPath;
}

/** 将原 PDF 每 2 或 4 页等比缩放拼版到单张 A4 页面 */
export async function nUpPdf(
  inputPath: string,
  outputPath: string,
  perSheet: 2 | 4,
  options?: { password?: string }
): Promise<string> {
  if (!fs.existsSync(inputPath)) throw new UserFacingError(`找不到文件：${inputPath}`);
  if (perSheet !== 2 && perSheet !== 4) throw new UserFacingError('拼版仅支持 2 合 1 或 4 合 1');
  const { PDFDocument } = await import('pdf-lib-with-encrypt');
  let src: any;
  try {
    src = await PDFDocument.load(fs.readFileSync(inputPath), options?.password ? { password: options.password } : undefined);
  } catch {
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
  const out = await PDFDocument.create();
  const pages = src.getPages();
  const margin = 24;
  // 2-up 用横向 A4 左右两列；4-up 用竖向 A4 2×2 网格
  const sheetWidth = perSheet === 2 ? 841.89 : 595.28;
  const sheetHeight = perSheet === 2 ? 595.28 : 841.89;
  const cols = 2;
  const rows = perSheet === 2 ? 1 : 2;
  const cellW = (sheetWidth - margin * (cols + 1)) / cols;
  const cellH = (sheetHeight - margin * (rows + 1)) / rows;

  for (let i = 0; i < pages.length; i += perSheet) {
    const sheet = out.addPage([sheetWidth, sheetHeight]);
    for (let slot = 0; slot < perSheet && i + slot < pages.length; slot++) {
      const embedded = await out.embedPage(pages[i + slot]);
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const boxX = margin + col * (cellW + margin);
      const boxY = sheetHeight - margin - (row + 1) * cellH - row * margin;
      const ratio = Math.min(cellW / embedded.width, cellH / embedded.height);
      const w = embedded.width * ratio;
      const h = embedded.height * ratio;
      sheet.drawPage(embedded, {
        x: boxX + (cellW - w) / 2,
        y: boxY + (cellH - h) / 2,
        width: w,
        height: h
      });
    }
  }

  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  fs.writeFileSync(outputPath, await out.save());
  return outputPath;
}

/** ========== v3.4 阶段 2：PDF 高频工具批量调度与失败隔离 ========== */

export interface PdfBatchResult {
  succeeded: string[];
  failed: { inputPath: string; error: string }[];
}

/**
 * 纯函数：为批量输出生成不冲突的目标路径。
 * 统一命名模板 `<basename><suffix>.pdf`，碰撞时追加 -2 / -3 ...
 */
export function buildBatchOutputPath(
  inputPath: string,
  outputDir: string,
  suffix: string,
  exists: (target: string) => boolean = p => fs.existsSync(p)
): string {
  const base = `${path.basename(inputPath, path.extname(inputPath))}${suffix}.pdf`;
  let candidate = path.join(outputDir, base);
  let index = 2;
  while (exists(candidate)) {
    candidate = path.join(outputDir, `${path.basename(inputPath, path.extname(inputPath))}${suffix}-${index}.pdf`);
    index += 1;
  }
  return candidate;
}

/**
 * 批量执行单个 PDF 工具：逐文件串行处理，单文件失败收集进 failed 且绝不阻断整批。
 * 返回的结构与规划一致：{ succeeded: string[]; failed: { inputPath; error }[] }。
 */
export async function runPdfBatch(
  inputPaths: string[],
  outputDir: string,
  suffix: string,
  task: (inputPath: string, outputPath: string) => Promise<string>
): Promise<PdfBatchResult> {
  const result: PdfBatchResult = { succeeded: [], failed: [] };
  fs.mkdirSync(outputDir, { recursive: true });
  for (const inputPath of inputPaths) {
    try {
      const outputPath = buildBatchOutputPath(inputPath, outputDir, suffix);
      const written = await task(inputPath, outputPath);
      result.succeeded.push(written || outputPath);
    } catch (error) {
      result.failed.push({
        inputPath,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return result;
}
