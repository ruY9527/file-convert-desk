import * as fs from 'fs';
import * as path from 'path';

/** 行级 OCR 置信度（0~100），供低置信度高亮校对使用 */
export interface OcrLineBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrLineConfidence {
  /** 1-based 行号，与输出文本行一一对应 */
  lineNumber: number;
  /** 0~100 */
  confidence: number;
  text: string;
  /** v3.4：tesseract 行级像素包围盒（用于双层 PDF 透明文本层定位） */
  bbox?: OcrLineBbox;
}

export interface OcrResult {
  text: string;
  lines: OcrLineConfidence[];
  /** confidence < threshold 的行 */
  lowConfidenceLines: OcrLineConfidence[];
  threshold: number;
  language: string;
  /** 低置信度行在输出文本中的 1-based 行号集合，便于编辑器高亮 */
  lowConfidenceLineNumbers: number[];
}

export interface OcrRunOptions {
  /** traineddata 语言代码，如 chi_sim+eng；默认 eng */
  language?: string;
  /** 低置信度阈值，默认 70 */
  threshold?: number;
  /** 本地 traineddata 所在目录；设置后完全离线，不触发任何网络下载 */
  langPath?: string;
  /** 缓存根目录 */
  cachePath?: string;
  /** 进度回调 0~100 */
  onProgress?: (percent: number, status: string) => void;
  /** 取消令牌 */
  isCancelled?: () => boolean;
}

export const DEFAULT_OCR_THRESHOLD = 70;
export const DEFAULT_OCR_LANGUAGE = 'eng';
const MAX_TRAINEDDATA_BYTES = 40 * 1024 * 1024;

/** 从 tesseract.js 的 data.lines 透传行级 confidence，并按输出文本行号对齐 */
export function extractLineConfidences(
  data: { lines?: { text?: string; confidence?: number; bbox?: OcrLineBbox }[]; text?: string },
  threshold = DEFAULT_OCR_THRESHOLD
): { lines: OcrLineConfidence[]; lowConfidenceLines: OcrLineConfidence[]; lowConfidenceLineNumbers: number[] } {
  const rawLines = Array.isArray(data.lines) ? data.lines : [];
  const lines: OcrLineConfidence[] = rawLines
    .map((line, index) => ({
      lineNumber: index + 1,
      confidence: typeof line.confidence === 'number' ? Math.max(0, Math.min(100, line.confidence)) : 0,
      text: (line.text || '').trim(),
      ...(line.bbox && typeof line.bbox === 'object'
        ? {
          bbox: {
            x0: Number(line.bbox.x0) || 0,
            y0: Number(line.bbox.y0) || 0,
            x1: Number(line.bbox.x1) || 0,
            y1: Number(line.bbox.y1) || 0
          }
        }
        : {})
    }))
    .filter(line => line.text.length > 0)
    .map((line, index) => ({ ...line, lineNumber: index + 1 }));

  const lowConfidenceLines = lines.filter(line => line.confidence < threshold);
  return {
    lines,
    lowConfidenceLines,
    lowConfidenceLineNumbers: lowConfidenceLines.map(line => line.lineNumber)
  };
}

/** 纯函数：从任意行级置信度列表计算低置信度行号（供编辑校对态复用） */
export function findLowConfidenceLines(
  lines: OcrLineConfidence[],
  threshold = DEFAULT_OCR_THRESHOLD
): OcrLineConfidence[] {
  return lines.filter(line => line.confidence < threshold);
}

/** 列出本地缓存的 traineddata 语言包 */
export function listOcrLanguages(cacheDir: string): { code: string; size: number }[] {
  if (!fs.existsSync(cacheDir)) return [];
  return fs.readdirSync(cacheDir)
    .filter(name => name.endsWith('.traineddata'))
    .map(name => ({
      code: name.replace(/\.traineddata$/, ''),
      size: fs.statSync(path.join(cacheDir, name)).size
    }))
    .filter(item => item.size > 0);
}

/** 手动导入本地 .traineddata 文件（离线场景），返回语言代码 */
export function importOcrLanguage(cacheDir: string, sourcePath: string): string {
  const base = path.basename(sourcePath);
  if (!base.endsWith('.traineddata')) throw new Error('请选择 .traineddata 语言包文件');
  const stat = fs.statSync(sourcePath);
  if (stat.size < 1024 || stat.size > MAX_TRAINEDDATA_BYTES) {
    throw new Error('语言包文件大小异常');
  }
  const code = base.replace(/\.traineddata$/, '');
  if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new Error('语言包文件名不合法');
  fs.mkdirSync(cacheDir, { recursive: true });
  const target = path.join(cacheDir, base);
  fs.copyFileSync(sourcePath, target);
  return code;
}

export function deleteOcrLanguage(cacheDir: string, code: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new Error('语言代码不合法');
  const target = path.join(cacheDir, `${code}.traineddata`);
  if (fs.existsSync(target)) fs.unlinkSync(target);
}

/** 检查所需语言包是否已在本地就绪；缺失时给出清晰离线提示，绝不自动联网下载 */
export function assertOcrLanguagesAvailable(
  cacheDir: string,
  language: string,
  extraLangPath?: string
): void {
  const codes = language.split('+').map(s => s.trim()).filter(Boolean);
  if (codes.length === 0) throw new Error('未指定 OCR 语言');
  for (const code of codes) {
    const local = path.join(cacheDir, `${code}.traineddata`);
    const extra = extraLangPath ? path.join(extraLangPath, `${code}.traineddata`) : '';
    if (!fs.existsSync(local) && !(extra && fs.existsSync(extra))) {
      throw new Error(`缺少离线语言包 ${code}.traineddata，请在「设置 → OCR 语言包」中手动导入`);
    }
  }
}

export const OCR_CANCELLED_MESSAGE = 'OCR 已取消';

/** 轻量结构类型：避免直接依赖 tesseract.js 的复杂泛型 */
export interface OcrWorkerHandle {
  recognize(image: string | Buffer | Uint8Array): Promise<{ data: unknown }>;
  terminate(): Promise<unknown>;
}

export interface CreateOcrWorkerOptions {
  language: string;
  langPath?: string;
  cachePath?: string;
  /** 单张图片识别进度 0~100（复用 Worker 时可按图片切换回调） */
  onProgress?: (percent: number, status: string) => void;
}

/**
 * 创建并复用一个 tesseract.js Worker（供扫描件 PDF 逐页与多图批量 OCR 共享）。
 * 仍以本地 langPath / cachePath 离线加载，严禁联网下载语言包。
 */
export async function createOcrWorker(options: CreateOcrWorkerOptions): Promise<OcrWorkerHandle> {
  const language = (options.language || DEFAULT_OCR_LANGUAGE).trim();
  const cacheDir = options.cachePath || '';
  const langPath = options.langPath || cacheDir;
  if (cacheDir) assertOcrLanguagesAvailable(cacheDir, language, options.langPath);

  const { createWorker, OEM } = await import('tesseract.js');
  const worker = await createWorker(language, OEM.LSTM_ONLY, {
    langPath,
    cachePath: cacheDir || undefined,
    cacheMethod: 'none',
    logger: message => {
      if (message.status === 'recognizing text' && typeof message.progress === 'number') {
        options.onProgress?.(Math.round(message.progress * 100), message.status);
      }
    }
  });
  return worker as unknown as OcrWorkerHandle;
}

/** 复用已创建 Worker 识别单张图片并透传行级置信度 */
export async function recognizeImageWithWorker(
  worker: OcrWorkerHandle,
  image: string | Buffer | Uint8Array,
  threshold = DEFAULT_OCR_THRESHOLD,
  language = DEFAULT_OCR_LANGUAGE,
  isCancelled?: () => boolean
): Promise<OcrResult> {
  if (isCancelled?.()) throw new Error(OCR_CANCELLED_MESSAGE);
  const result = await worker.recognize(image);
  if (isCancelled?.()) throw new Error(OCR_CANCELLED_MESSAGE);
  const data = result.data as unknown as { text?: string; lines?: { text?: string; confidence?: number; bbox?: OcrLineBbox }[] };
  const { lines, lowConfidenceLines, lowConfidenceLineNumbers } = extractLineConfidences(data, threshold);
  return {
    text: (data.text || '').replace(/\r\n?/g, '\n').trim(),
    lines,
    lowConfidenceLines,
    lowConfidenceLineNumbers,
    threshold,
    language
  };
}

/**
 * 运行本地 OCR 识别并透传行级置信度。
 * 使用 tesseract.js 纯 WASM 引擎；严禁在缺少本地语言包时联网下载，保持 100% 离线。
 */
export async function runOcr(
  imagePath: string,
  options: OcrRunOptions = {}
): Promise<OcrResult> {
  const language = (options.language || DEFAULT_OCR_LANGUAGE).trim();
  const threshold = options.threshold ?? DEFAULT_OCR_THRESHOLD;
  const worker = await createOcrWorker({
    language, langPath: options.langPath, cachePath: options.cachePath,
    onProgress: (percent, status) => options.onProgress?.(percent, status)
  });
  try {
    return await recognizeImageWithWorker(worker, imagePath, threshold, language, options.isCancelled);
  } finally {
    await worker.terminate();
  }
}

/* ========== v3.4 阶段 3：多图批量 OCR（单 Worker 复用） ========== */

export interface BatchImageOcrOptions {
  inputPaths: string[];
  language: string;
  threshold?: number;
  mergeIntoSingle: boolean;
  outputFormat: 'md' | 'docx' | 'txt';
  outputDir: string;
  langPath?: string;
  cachePath?: string;
  onProgress?: (info: { index: number; total: number; percent: number }) => void;
  isCancelled?: () => boolean;
}

/** 主进程 IPC 调用请求（进度与取消由主进程注入） */
export type BatchImageOcrRunRequest = Omit<
  BatchImageOcrOptions, 'cachePath' | 'onProgress' | 'isCancelled'
>;

export interface BatchImageOcrItem {
  inputPath: string;
  outputPath: string;
  text: string;
  lowConfidenceLines: number[];
  lowConfidenceLineNumbers: number[];
}

export interface BatchImageOcrResult {
  outputs: string[];
  items: BatchImageOcrItem[];
  text: string;
  cancelled: boolean;
}

/** 纯函数：按输出格式将文本编码为 Buffer（md/txt 直出 UTF-8，docx 复用 text-converter） */
export async function encodeOcrText(
  text: string,
  format: 'md' | 'docx' | 'txt' | 'searchable-pdf'
): Promise<Buffer> {
  if (format === 'docx') {
    const { TextConverter } = await import('./text-converter');
    return new TextConverter().toDOCX(text);
  }
  return Buffer.from(text, 'utf-8');
}

/**
 * 多图批量 OCR：单个 Worker 复用，逐图汇报进度，支持中途取消并释放 Worker。
 * 取消时保留已完成的输出并在结果中标记 cancelled。
 */
export async function runBatchOcr(options: BatchImageOcrOptions): Promise<BatchImageOcrResult> {
  const inputPaths = Array.isArray(options.inputPaths) ? options.inputPaths.filter(p => typeof p === 'string' && p) : [];
  if (inputPaths.length === 0) throw new Error('请至少选择一张图片');
  if (!options.outputDir) throw new Error('缺少输出目录');
  const language = (options.language || DEFAULT_OCR_LANGUAGE).trim();
  const threshold = options.threshold ?? DEFAULT_OCR_THRESHOLD;
  const format = options.outputFormat === 'docx' ? 'docx' : options.outputFormat === 'md' ? 'md' : 'txt';
  fs.mkdirSync(options.outputDir, { recursive: true });

  const total = inputPaths.length;
  let currentIndex = 0;
  let subProgress = 0;
  const report = () => options.onProgress?.({
    index: currentIndex + 1,
    total,
    percent: Math.round(((currentIndex + subProgress / 100) / total) * 100)
  });

  const worker = await createOcrWorker({
    language, langPath: options.langPath, cachePath: options.cachePath,
    onProgress: percent => { subProgress = percent; report(); }
  });

  const items: BatchImageOcrItem[] = [];
  const outputs: string[] = [];
  const combinedTexts: string[] = [];
  let cancelled = false;
  let globalLineOffset = 0;
  try {
    for (let i = 0; i < inputPaths.length; i += 1) {
      if (options.isCancelled?.()) { cancelled = true; break; }
      currentIndex = i;
      subProgress = 0;
      report();
      try {
        const result = await recognizeImageWithWorker(worker, inputPaths[i], threshold, language, options.isCancelled);
        const base = path.basename(inputPaths[i], path.extname(inputPaths[i]));
        const target = options.mergeIntoSingle
          ? path.join(options.outputDir, `ocr-batch.${format}`)
          : path.join(options.outputDir, `${base}.ocr.${format}`);
        if (!options.mergeIntoSingle) {
          fs.writeFileSync(target, await encodeOcrText(result.text, format));
          outputs.push(target);
        }
        combinedTexts.push(result.text);
        items.push({
          inputPath: inputPaths[i],
          outputPath: target,
          text: result.text,
          lowConfidenceLines: result.lowConfidenceLines.map(l => l.lineNumber),
          lowConfidenceLineNumbers: result.lowConfidenceLineNumbers.map(n => n + globalLineOffset)
        });
        // 与合并文本拼接时的行偏移一致（每张图之间空一行）
        globalLineOffset += result.text.split('\n').length + 1;
      } catch (error) {
        if (error instanceof Error && error.message === OCR_CANCELLED_MESSAGE) { cancelled = true; break; }
        throw error;
      }
    }
    if (options.mergeIntoSingle && combinedTexts.length > 0) {
      const merged = combinedTexts.join('\n\n');
      const target = path.join(options.outputDir, `ocr-batch.${format}`);
      fs.writeFileSync(target, await encodeOcrText(merged, format));
      outputs.push(target);
    }
    const text = combinedTexts.join('\n\n');
    options.onProgress?.({ index: Math.min(total, currentIndex + (cancelled ? 0 : 1)), total, percent: cancelled ? Math.round((currentIndex / total) * 100) : 100 });
    return { outputs, items, text, cancelled };
  } finally {
    await worker.terminate();
  }
}
