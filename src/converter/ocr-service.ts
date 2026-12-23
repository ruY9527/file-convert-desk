import * as fs from 'fs';
import * as path from 'path';

/** 行级 OCR 置信度（0~100），供低置信度高亮校对使用 */
export interface OcrLineConfidence {
  /** 1-based 行号，与输出文本行一一对应 */
  lineNumber: number;
  /** 0~100 */
  confidence: number;
  text: string;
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
  data: { lines?: { text?: string; confidence?: number }[]; text?: string },
  threshold = DEFAULT_OCR_THRESHOLD
): { lines: OcrLineConfidence[]; lowConfidenceLines: OcrLineConfidence[]; lowConfidenceLineNumbers: number[] } {
  const rawLines = Array.isArray(data.lines) ? data.lines : [];
  const lines: OcrLineConfidence[] = rawLines
    .map((line, index) => ({
      lineNumber: index + 1,
      confidence: typeof line.confidence === 'number' ? Math.max(0, Math.min(100, line.confidence)) : 0,
      text: (line.text || '').trim()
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

  try {
    if (options.isCancelled?.()) throw new Error('OCR 已取消');
    const result = await worker.recognize(imagePath);
    if (options.isCancelled?.()) throw new Error('OCR 已取消');
    const data = result.data as unknown as { text?: string; lines?: { text?: string; confidence?: number }[] };
    const { lines, lowConfidenceLines, lowConfidenceLineNumbers } = extractLineConfidences(data, threshold);
    return {
      text: (data.text || '').replace(/\r\n?/g, '\n').trim(),
      lines,
      lowConfidenceLines,
      lowConfidenceLineNumbers,
      threshold,
      language
    };
  } finally {
    await worker.terminate();
  }
}
