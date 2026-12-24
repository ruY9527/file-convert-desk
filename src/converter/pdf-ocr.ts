/**
 * v3.4 阶段 3：离线 OCR 2.0——扫描件 PDF 逐页识别与可检索双层 PDF 合成。
 * 设计红线：
 * - 100% 离线（复用本地 tesseract.js Worker 与本地语言包）；
 * - 单次任务复用同一个 Worker，逐页渲染后立即释放 Canvas 缓冲，避免内存累积；
 * - 默认单次上限 200 页，超出时提示用页码范围分批；
 * - 双层 PDF 使用不可见文本层（Tr 3 + ToUnicode CMap），不改变原图观感。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { parsePageRanges } from './pdf-tools';
import { PdfPasswordError, classifyPdfPasswordError } from './pdf-password';
import { loadPdfJs } from './dynamic-import';
import { ensureCanvasGlobals } from './canvas-env';
import {
  OCR_CANCELLED_MESSAGE, OcrLineConfidence, createOcrWorker, encodeOcrText,
  recognizeImageWithWorker
} from './ocr-service';

export type OcrOutputFormat = 'searchable-pdf' | 'md' | 'docx' | 'txt';

export const MAX_OCR_PDF_PAGES = 200;
export const OCR_SEARCHABLE_FONT_WARNING =
  '双层 PDF 使用标准 CID 中文字体（STSong-Light，未嵌入），部分阅读器可能替换字体；建议同时导出 MD/DOCX 校对';
export const OCR_MAX_PAGES_MESSAGE =
  '单次最多处理 200 页，请通过页码范围分批识别';

export interface PdfOcrLine {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface PdfOcrTextPlacement {
  x: number;
  y: number;
  angle: number;
  fontSize: number;
}

export interface PdfOcrPageResult {
  /** 1-based 页码 */
  page: number;
  text: string;
  lines: (OcrLineConfidence & { placement?: PdfOcrTextPlacement })[];
  /** 页内 1-based 低置信度行号 */
  lowConfidenceLines: number[];
}

export interface PdfOcrProgress {
  page: number;
  totalPages: number;
  percent: number;
}

export interface PdfOcrOptions {
  /** 待识别的扫描件 PDF 路径 */
  inputPath: string;
  language: string;
  threshold?: number;
  /** 如 "1-5, 8"；留空表示全部页面 */
  pageRanges?: string;
  /** 页面渲染倍率，默认 2 */
  scale?: 1.5 | 2;
  outputFormat: OcrOutputFormat;
  outputPath: string;
  langPath?: string;
  cachePath?: string;
  onProgress?: (info: PdfOcrProgress) => void;
  isCancelled?: () => boolean;
}

/** 主进程/CLI 调用请求（输出路径可省略，由主进程按输入目录推导） */
export type PdfOcrRunRequest = Omit<
  PdfOcrOptions, 'inputPath' | 'outputPath' | 'cachePath' | 'onProgress' | 'isCancelled'
> & { outputPath?: string };

export interface PdfOcrResult {
  inputPath: string;
  outputPath: string;
  outputFormat: OcrOutputFormat;
  totalPages: number;
  processedPages: number[];
  pages: PdfOcrPageResult[];
  text: string;
  lowConfidenceLineNumbers: number[];
  warnings: string[];
  cancelled: boolean;
}

export type PdfOcrRenderer = (options: {
  pdfPath: string;
  /** 选中的 1-based 页码列表 */
  pages: number[];
  scale: 1.5 | 2;
  language: string;
  threshold: number;
  langPath?: string;
  cachePath?: string;
  onProgress?: (info: PdfOcrProgress) => void;
  isCancelled?: () => boolean;
}) => Promise<{ pages: PdfOcrPageResult[]; cancelled: boolean; warnings: string[] }>;

/** 纯函数：选择待识别页面并执行 200 页上限保护 */
export function selectOcrPages(
  pageRanges: string | undefined,
  totalPages: number,
  maxPages: number = MAX_OCR_PDF_PAGES
): number[] {
  if (totalPages <= 0) throw new UserFacingError('PDF 没有可处理的页面');
  const selected = parsePageRanges(pageRanges || '', totalPages);
  if (selected.length > maxPages) throw new UserFacingError(OCR_MAX_PAGES_MESSAGE);
  return selected;
}

/** 纯函数：将文本编码为 PDF UniGB-UCS2-H 所需的 UTF-16BE 十六进制串 */
export function encodeUcs2Hex(text: string): string {
  const units: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp == null) continue;
    if (cp <= 0xffff) {
      units.push(cp);
    } else {
      // 非 BMP 字符降级为 '?'，避免超出 UCS-2 码位范围导致搜索层错位
      units.push(0x3f);
    }
  }
  const buffer = Buffer.alloc(units.length * 2);
  units.forEach((unit, index) => buffer.writeUInt16BE(unit, index * 2));
  return buffer.toString('hex').toUpperCase();
}

/** 纯函数：为不可见文本层生成 ToUnicode CMap（UCS-2 码位恒等映射） */
export function buildToUnicodeCMap(text: string): string {
  const codes = new Set<number>();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp != null && cp <= 0xffff) codes.add(cp);
  }
  const sorted = Array.from(codes).sort((a, b) => a - b);
  const hex4 = (value: number) => value.toString(16).toUpperCase().padStart(4, '0');
  const blocks: string[] = [];
  for (let i = 0; i < sorted.length; i += 100) {
    const chunk = sorted.slice(i, i + 100);
    blocks.push(`${chunk.length} beginbfchar`);
    for (const cp of chunk) {
      blocks.push(`<${hex4(cp)}> <${hex4(cp)}>`);
    }
    blocks.push('endbfchar');
  }
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /FCD-UTF16 def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end'
  ].join('\n');
}

/**
 * 纯函数：根据行 bbox 与视口坐标映射，计算不可见文本在当前 PDF 页面的放置参数。
 * 通过方向向量推导角度，天然兼容旋转页面。
 */
export function computeTextPlacement(
  bbox: PdfOcrLine['bbox'],
  convertToPdfPoint: (x: number, y: number) => [number, number]
): PdfOcrTextPlacement {
  const origin = convertToPdfPoint(bbox.x0, bbox.y1);
  const dirPoint = convertToPdfPoint(bbox.x1, bbox.y1);
  const downPoint = convertToPdfPoint(bbox.x0, bbox.y0);
  const dx = dirPoint[0] - origin[0];
  const dy = dirPoint[1] - origin[1];
  const angle = Math.atan2(dy, dx);
  const lineHeight = Math.hypot(downPoint[0] - origin[0], downPoint[1] - origin[1]);
  const fontSize = Math.max(4, Math.min(72, lineHeight * 0.82 || 10));
  return { x: origin[0], y: origin[1], angle, fontSize };
}

/** 纯函数：按行生成不可见文本（3 Tr）内容流操作符 */
export function buildInvisibleTextContent(
  lines: (OcrLineConfidence & { placement?: PdfOcrTextPlacement })[],
  fontKey: string
): string {
  const ops: string[] = ['q'];
  for (const line of lines) {
    if (!line.placement || !line.text.trim()) continue;
    const hex = encodeUcs2Hex(line.text.trim());
    if (!hex) continue;
    const { x, y, angle, fontSize } = line.placement;
    const cos = Math.cos(angle).toFixed(4);
    const sin = Math.sin(angle).toFixed(4);
    ops.push(
      `BT 3 Tr /${fontKey} ${fontSize.toFixed(2)} Tf ` +
      `${cos} ${sin} ${(-Number(sin)).toFixed(4)} ${cos} ${x.toFixed(2)} ${y.toFixed(2)} Tm <${hex}> Tj ET`
    );
  }
  ops.push('Q');
  return ops.join('\n');
}

/** 提取 tesseract data.lines 中的文本、置信度与 bbox */
export function extractPdfOcrLines(
  data: { lines?: { text?: string; confidence?: number; bbox?: PdfOcrLine['bbox'] }[] }
): PdfOcrLine[] {
  const raw = Array.isArray(data.lines) ? data.lines : [];
  return raw
    .filter(line => typeof line.text === 'string' && line.text.trim().length > 0 && line.bbox)
    .map(line => ({
      text: (line.text || '').trim(),
      confidence: Math.max(0, Math.min(100, typeof line.confidence === 'number' ? line.confidence : 0)),
      bbox: {
        x0: Number(line.bbox!.x0) || 0,
        y0: Number(line.bbox!.y0) || 0,
        x1: Number(line.bbox!.x1) || 0,
        y1: Number(line.bbox!.y1) || 0
      }
    }));
}

/** 默认逐页渲染 + 识别（单 Worker 复用，逐页释放 Canvas） */
const defaultRecognizePdfPages: PdfOcrRenderer = async options => {
  const data = new Uint8Array(fs.readFileSync(options.pdfPath));
  const pdfjsLib = await loadPdfJs();
  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data }).promise;
  } catch (error) {
    const code = classifyPdfPasswordError(error);
    if (code) throw new PdfPasswordError(code);
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }

  let currentPercent = 0;
  const worker = await createOcrWorker({
    language: options.language,
    langPath: options.langPath,
    cachePath: options.cachePath,
    onProgress: (percent, status) => {
      if (status === 'recognizing text') currentPercent = percent;
    }
  });

  const results: PdfOcrPageResult[] = [];
  const totalSelected = options.pages.length;
  let cancelled = false;
  try {
    for (let i = 0; i < options.pages.length; i += 1) {
      if (options.isCancelled?.()) { cancelled = true; break; }
      const pageNumber = options.pages[i];
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: options.scale });
      const width = Math.max(1, Math.round(viewport.width));
      const height = Math.max(1, Math.round(viewport.height));
      // 逐页创建并在识别前释放像素缓冲，避免百页任务累积 Canvas 内存
      const { createCanvas } = await ensureCanvasGlobals();
      const canvas = createCanvas(width, height);
      try {
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        await page.render({ canvasContext: context as any, viewport }).promise;
        const png = canvas.toBuffer('image/png');
        canvas.width = 0;
        canvas.height = 0;

        currentPercent = 0;
        let result;
        try {
          result = await recognizeImageWithWorker(
            worker, png, options.threshold, options.language, options.isCancelled
          );
        } catch (error) {
          if (error instanceof Error && error.message === OCR_CANCELLED_MESSAGE) {
            cancelled = true;
            break;
          }
          throw error;
        }
        const convert = (x: number, y: number): [number, number] => {
          const point = viewport.convertToPdfPoint(x, y);
          return [Number(point[0]) || 0, Number(point[1]) || 0];
        };
        const lines = result.lines.map(line => ({
          ...line,
          placement: line.bbox ? computeTextPlacement(line.bbox, convert) : undefined
        }));
        results.push({
          page: pageNumber,
          text: result.text,
          lines,
          lowConfidenceLines: result.lowConfidenceLineNumbers
        });
        options.onProgress?.({
          page: pageNumber,
          totalPages: totalSelected,
          percent: Math.min(100, Math.round(
            ((i + Math.max(0, Math.min(1, currentPercent / 100))) / totalSelected) * 100
          ))
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup?.();
      }
    }
  } finally {
    await worker.terminate();
    await pdf.destroy?.();
  }
  return { pages: results, cancelled, warnings: [] };
};

/** 将不可见文本层注入原 PDF 并输出可检索双层 PDF */
export async function composeSearchablePdf(
  inputPath: string,
  outputPath: string,
  pages: PdfOcrPageResult[]
): Promise<string[]> {
  const { PDFDocument, PDFName } = await import('pdf-lib');
  const doc = await PDFDocument.load(fs.readFileSync(inputPath), { ignoreEncryption: true });
  const context = doc.context as any;
  const allText = pages.map(p => p.lines.map(l => l.text).join('\n')).join('\n');
  const hasCjk = /[\u3400-\u9fff]/.test(allText);
  const warnings: string[] = [];
  if (!allText.trim()) {
    warnings.push('未识别到任何文字，双层 PDF 仅保留原始页面');
  }
  const cmapRef = context.register(context.flateStream(buildToUnicodeCMap(allText), {}));
  const descriptorRef = context.register(context.obj({
    Type: 'FontDescriptor',
    FontName: 'STSong-Light',
    Flags: 4,
    FontBBox: [-25, -254, 1000, 880],
    ItalicAngle: 0,
    Ascent: 880,
    Descent: -120,
    CapHeight: 880,
    StemV: 60
  }));
  const descendantFontRef = context.register(context.obj({
    Type: 'Font',
    Subtype: 'CIDFontType0',
    BaseFont: 'STSong-Light',
    CIDSystemInfo: context.obj({ Registry: 'Adobe', Ordering: 'GB1', Supplement: 0 }),
    FontDescriptor: descriptorRef
  }));
  const fontDict = context.obj({
    Type: 'Font',
    Subtype: 'Type0',
    BaseFont: 'STSong-Light',
    Encoding: 'UniGB-UCS2-H',
    DescendantFonts: [descendantFontRef]
  });
  fontDict.set(PDFName.of('ToUnicode'), cmapRef);
  const fontRef = context.register(fontDict);

  for (const pageResult of pages) {
    if (pageResult.lines.length === 0) continue;
    if (pageResult.page < 1 || pageResult.page > doc.getPageCount()) continue;
    const page = doc.getPage(pageResult.page - 1);
    const fontKey = page.node.newFontDictionary('FCDOcr', fontRef).toString().replace(/^\//, '');
    const content = buildInvisibleTextContent(pageResult.lines, fontKey);
    const streamRef = context.register(context.flateStream(content, {}));
    page.node.addContentStream(streamRef);
  }
  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  fs.writeFileSync(outputPath, await doc.save({ useObjectStreams: false }));
  if (hasCjk) warnings.push(OCR_SEARCHABLE_FONT_WARNING);
  return warnings;
}

/** 汇总多页文本并计算全局低置信度行号 */
export function combinePdfOcrPages(pages: PdfOcrPageResult[]): { text: string; lowConfidenceLineNumbers: number[] } {
  const chunks: string[] = [];
  const lowLines: number[] = [];
  let lineCursor = 0;
  for (const page of pages) {
    chunks.push(page.text);
    for (const localLine of page.lowConfidenceLines) {
      lowLines.push(lineCursor + localLine);
    }
    lineCursor += page.text.split('\n').length + 1; // 页面之间空一行
  }
  return { text: chunks.join('\n\n'), lowConfidenceLineNumbers: lowLines };
}

/** 根据输出格式推导默认导出扩展名 */
export function ocrExtensionForFormat(format: OcrOutputFormat): string {
  if (format === 'searchable-pdf') return 'pdf';
  if (format === 'docx') return 'docx';
  if (format === 'md') return 'md';
  return 'txt';
}

/**
 * 扫描件 PDF 离线 OCR：支持页码范围、单 Worker 复用、进度/取消与多格式导出。
 * 渲染器可注入以便单元测试（默认使用 pdfjs + @napi-rs/canvas + tesseract.js）。
 */
export async function runPdfOcr(
  options: PdfOcrOptions,
  renderer: PdfOcrRenderer = defaultRecognizePdfPages
): Promise<PdfOcrResult> {
  if (!options || !options.outputPath) throw new UserFacingError('缺少输出路径');
  if (!options.inputPath) throw new UserFacingError('缺少要识别的 PDF 路径');
  if (!fs.existsSync(options.inputPath)) throw new UserFacingError('找不到要识别的 PDF 文件');
  const pdfPath = options.inputPath;
  const format: OcrOutputFormat = ['searchable-pdf', 'md', 'docx', 'txt'].includes(options.outputFormat)
    ? options.outputFormat : 'searchable-pdf';
  const scale: 1.5 | 2 = options.scale === 1.5 ? 1.5 : 2;
  const threshold = options.threshold ?? 70;

  const raw = new Uint8Array(fs.readFileSync(pdfPath));
  const pdfjsLib = await loadPdfJs();
  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data: raw }).promise;
  } catch (error) {
    const code = classifyPdfPasswordError(error);
    if (code) throw new PdfPasswordError(code);
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
  const totalPages: number = pdf.numPages;
  await pdf.destroy?.();

  const selected = selectOcrPages(options.pageRanges, totalPages);
  const rendered = await renderer({
    pdfPath, pages: selected, scale, language: options.language, threshold,
    langPath: options.langPath, cachePath: options.cachePath,
    onProgress: options.onProgress, isCancelled: options.isCancelled
  });

  const pages = rendered.pages;
  const { text, lowConfidenceLineNumbers } = combinePdfOcrPages(pages);
  const warnings = [...rendered.warnings];
  const cancelled = rendered.cancelled;

  if (!cancelled) {
    fs.mkdirSync(path.dirname(path.resolve(options.outputPath)), { recursive: true });
    if (format === 'searchable-pdf') {
      warnings.push(...await composeSearchablePdf(pdfPath, options.outputPath, pages));
    } else {
      const buffer = await encodeOcrText(text, format);
      fs.writeFileSync(options.outputPath, buffer);
    }
  }

  return {
    inputPath: pdfPath,
    outputPath: options.outputPath,
    outputFormat: format,
    totalPages,
    processedPages: pages.map(p => p.page),
    pages,
    text,
    lowConfidenceLineNumbers,
    warnings,
    cancelled
  };
}

export { OCR_CANCELLED_MESSAGE };
