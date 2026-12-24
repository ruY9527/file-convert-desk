import {
  FileFormat,
  ConversionOptions,
  ConversionResult,
  ConversionReport,
  ConversionCallback,
  HtmlToPdfRenderer,
  PdfHtmlOutput,
  ConverterAdapter
} from '../types';
import {
  createAdapterRegistry,
  getCapabilityTable,
  getInputFormats,
  getOutputFormats
} from './adapters';
import { PdfPasswordError } from './pdf-password';
import { OverwriteConfirmError, UserFacingError, UNSUPPORTED_DOC_MESSAGE } from './errors';
import { renderFilenameTemplate } from './filename-template';
import { resolvePreservedOutputDir } from './path-safety';
import * as path from 'path';
import * as fs from 'fs';

const FORMAT_EXTENSIONS: Record<string, FileFormat> = {
  '.pdf': 'pdf',
  '.docx': 'docx',
  '.md': 'md',
  '.markdown': 'md',
  '.html': 'html',
  '.htm': 'html',
  '.txt': 'txt',
  '.rtf': 'rtf',
  '.png': 'png',
  '.jpg': 'jpg',
  '.jpeg': 'jpg',
  '.webp': 'webp',
  '.svg': 'svg',
  '.bmp': 'bmp',
  '.xlsx': 'xlsx',
  '.csv': 'csv',
  '.tsv': 'tsv',
  '.pptx': 'pptx',
  '.epub': 'epub',
  '.eml': 'eml',
  // v3.1 新格式
  '.srt': 'srt',
  '.vtt': 'vtt',
  '.opml': 'opml',
  '.ics': 'ics',
  '.vcf': 'vcf',
  '.odt': 'odt',
  '.ods': 'ods',
  '.odp': 'odp',
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.xml': 'xml'
};

/** 扩展名别名：与注册表输入格式共用同一套可转换集合 */
const FORMAT_ALIASES: Record<string, FileFormat> = {
  '.markdown': 'md',
  '.htm': 'html',
  '.jpeg': 'jpg',
  '.yml': 'yaml'
};

/** 真正具备转换能力的输入扩展名（供文件选择器与文件夹扫描复用） */
export const SUPPORTED_EXTENSIONS: string[] = Array.from(new Set([
  ...getInputFormats(createAdapterRegistry()).map(format => `.${format}`),
  ...Object.keys(FORMAT_ALIASES)
]));

/** 统一的文件格式检测：.doc 为二进制 OLE2 格式，不在支持范围内 */
export function detectFormat(filePath: string): FileFormat {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.doc') {
    throw new UserFacingError(UNSUPPORTED_DOC_MESSAGE);
  }
  return FORMAT_EXTENSIONS[ext] || 'txt';
}

const isSamePath = (a: string, b: string): boolean =>
  path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** 从候选路径开始找第一个不存在、且不等于源文件的路径 */
function findAvailablePath(
  candidate: string,
  inputPath: string,
  ext: string,
  fileExists: (p: string) => boolean
): string {
  const dir = path.dirname(candidate);
  const base = path.basename(candidate, path.extname(candidate));
  for (let index = 0; index < 10000; index += 1) {
    const suffix = index === 0 ? '' : ` (${index})`;
    const target = path.join(dir, `${base}${suffix}${ext}`);
    if (!isSamePath(target, inputPath) && !fileExists(target)) return target;
  }
  throw new Error('可用文件名已耗尽，请更换保存位置');
}

/**
 * 计算输出路径。outputPath 为完整目标路径，outputDir 为目录，filename 为不含扩展名的文件名。
 * 源文件永不被覆盖（最高优先级）；其余同名冲突按 conflictStrategy 处理。
 */
export function getOutputPath(
  inputPath: string,
  options: ConversionOptions,
  fileExists: (target: string) => boolean = (target) => fs.existsSync(target)
): string {
  const ext = `.${options.targetFormat}`;
  const inputBase = path.basename(inputPath, path.extname(inputPath));
  let baseName = options.filename || inputBase;
  if (options.filenameTemplate && options.filenameTemplate.trim()) {
    baseName = renderFilenameTemplate(options.filenameTemplate, {
      name: inputBase,
      target: options.targetFormat,
      index: options.fileIndex ?? 1
    });
  }
  if (baseName.toLowerCase().endsWith(ext)) {
    baseName = baseName.slice(0, -ext.length);
  }
  if (!baseName) baseName = inputBase;

  // 保留相对目录层级（校验防路径穿越）
  let outputDir = options.outputDir || path.dirname(inputPath);
  if (options.folderOutputMode === 'preserve' && options.relativeDir && options.outputDir) {
    outputDir = resolvePreservedOutputDir(outputDir, options.relativeDir);
  }
  let candidate: string;

  if (options.outputPath) {
    const target = options.outputPath.trim();
    if (/[\\/]$/.test(target)) {
      candidate = path.join(target, `${baseName}${ext}`);
    } else {
      const resolved = path.isAbsolute(target) ? target : path.resolve(outputDir, target);
      candidate = path.extname(resolved).toLowerCase() === ext ? resolved : `${resolved}${ext}`;
    }
  } else {
    candidate = path.join(outputDir, `${baseName}${ext}`);
  }

  // 源文件保护：任何策略下都不得覆盖源文件
  if (isSamePath(candidate, inputPath)) {
    const protectedCandidate = path.join(path.dirname(candidate), `${baseName}_converted${ext}`);
    return findAvailablePath(protectedCandidate, inputPath, ext, fileExists);
  }

  const strategy = options.conflictStrategy || 'auto-number';
  if (strategy === 'overwrite-confirm') {
    if (fileExists(candidate) && !options.allowOverwrite) {
      throw new OverwriteConfirmError(candidate);
    }
    return candidate;
  }

  if (strategy === 'suffix-converted') {
    const suffixed = path.join(path.dirname(candidate), `${baseName}_converted${ext}`);
    return findAvailablePath(suffixed, inputPath, ext, fileExists);
  }

  return findAvailablePath(candidate, inputPath, ext, fileExists);
}

function isPdfHtmlOutput(value: Buffer | PdfHtmlOutput): value is PdfHtmlOutput {
  return !Buffer.isBuffer(value) && typeof value === 'object' && value.kind === 'pdf-html';
}

export class FileConverter {
  readonly adapters: Map<FileFormat, ConverterAdapter>;
  private htmlToPdfRenderer?: HtmlToPdfRenderer;

  constructor(renderer?: HtmlToPdfRenderer) {
    this.htmlToPdfRenderer = renderer;
    this.adapters = createAdapterRegistry();
  }

  /** 动态能力表，供前端按源格式生成目标格式下拉框 */
  getCapabilityTable(): Record<FileFormat, FileFormat[]> {
    return getCapabilityTable(this.adapters);
  }

  getInputFormats(): FileFormat[] {
    return getInputFormats(this.adapters);
  }

  getOutputFormats(): FileFormat[] {
    return getOutputFormats(this.adapters);
  }

  async convert(
    inputPath: string,
    options: ConversionOptions,
    onProgress?: ConversionCallback
  ): Promise<ConversionResult> {
    const startTime = Date.now();

    try {
      onProgress?.({ status: 'reading', progress: 0, message: '正在读取文件...' });

      const inputFormat = detectFormat(inputPath);
      const adapter = this.adapters.get(inputFormat);
      if (!adapter) {
        throw new UserFacingError(
          `暂不支持直接转换 ${inputFormat.toUpperCase()} 文件，请先在对应软件中另存为受支持的格式`
        );
      }
      if (!adapter.supportedTargets.includes(options.targetFormat)) {
        throw new UserFacingError(`暂不支持将 ${inputFormat.toUpperCase()} 转换为 ${options.targetFormat.toUpperCase()}`);
      }

      onProgress?.({ status: 'reading', progress: 20, message: '正在解析文件...' });
      const outputPath = getOutputPath(inputPath, options);

      onProgress?.({ status: 'converting', progress: 40, message: '正在转换...' });
      const produced = await adapter.convert(inputPath, options.targetFormat, options, this.htmlToPdfRenderer);

      let output: Buffer;
      if (isPdfHtmlOutput(produced)) {
        if (!this.htmlToPdfRenderer) {
          throw new UserFacingError('当前环境不支持静默导出 PDF，请在桌面应用中使用 PDF 导出');
        }
        onProgress?.({ status: 'converting', progress: 65, message: '正在生成 PDF...' });
        output = await this.htmlToPdfRenderer(produced.html, produced.options || options);
      } else {
        output = produced;
      }

      onProgress?.({ status: 'writing', progress: 80, message: '正在保存文件...' });
      const outputDir = path.dirname(outputPath);
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }
      fs.writeFileSync(outputPath, output);

      onProgress?.({ status: 'completed', progress: 100, message: '转换完成' });
      return {
        success: true,
        outputPath,
        duration: Date.now() - startTime,
        report: buildConversionReport(inputPath, outputPath, output.length)
      };
    } catch (error) {
      console.error('转换错误:', error);
      const errorMessage = error instanceof Error ? error.message : '未知错误';
      onProgress?.({ status: 'error', progress: 0, message: errorMessage });

      if (error instanceof OverwriteConfirmError) {
        return {
          success: false,
          code: error.code,
          candidatePath: error.candidatePath,
          error: errorMessage,
          duration: Date.now() - startTime
        };
      }

      if (error instanceof PdfPasswordError) {
        return {
          success: false,
          code: error.code,
          error: errorMessage,
          duration: Date.now() - startTime
        };
      }

      return {
        success: false,
        error: error instanceof UserFacingError ? errorMessage : this.getUserFriendlyError(errorMessage),
        duration: Date.now() - startTime
      };
    }
  }

  /** 将底层异常映射为面向普通用户的提示，绝不包含堆栈或绝对路径 */
  getUserFriendlyError(error: string): string {
    const lower = error.toLowerCase();
    if (lower.includes('password') || lower.includes('encrypted')) {
      return '这个文件有密码保护，请输入密码';
    }
    if (lower.includes('corrupt') || lower.includes('invalid') || lower.includes('eof')) {
      return '文件打不开，可能已经损坏。建议用创建这个文件的软件重新保存一次';
    }
    if (lower.includes('enospc') || lower.includes('disk') || lower.includes('space')) {
      return '磁盘空间不够了，请清理一些空间后重试';
    }
    if (lower.includes('eacces') || lower.includes('eperm') || lower.includes('read-only') || lower.includes('readonly')) {
      return '没有写入权限，请换一个可写的保存位置，或以只读方式打开文件';
    }
    if (lower.includes('enoent') || lower.includes('not found')) {
      return '找不到文件，请确认文件存在';
    }
    if (lower.includes('enametoolong') || lower.includes('filename too long')) {
      return '文件名或路径太长，请缩短后重试';
    }
    return '转换过程中出现问题，请重试';
  }
}

/** 计算体积变化百分比（负数表示减小，保留 1 位小数） */
export function computeSizeDeltaPercent(inputSize: number, outputSize: number): number {
  if (inputSize <= 0) return 0;
  return Math.round(((outputSize - inputSize) / inputSize) * 1000) / 10;
}

/** 基于输入输出体积与页数生成体检报告（非致命告警为空时也可展示体积/耗时） */
export function buildConversionReport(
  inputPath: string,
  outputPath: string,
  outputSize: number,
  warnings: ConversionReport['warnings'] = []
): ConversionReport {
  let inputSize = 0;
  try { inputSize = fs.statSync(inputPath).size; } catch { inputSize = 0; }
  return {
    inputSize,
    outputSize,
    sizeDeltaPercent: computeSizeDeltaPercent(inputSize, outputSize),
    warnings
  };
}

export * from './errors';
export * from './pdf-converter';
export * from './pdf-layout';
export * from './pdf-password';
export * from './docx-converter';
export * from './markdown-converter';
export * from './html-converter';
export * from './text-converter';
export * from './spreadsheet-converter';
export * from './pptx-converter';
export * from './epub-converter';
export * from './table-extract';
export * from './filename-template';
export * from './output-path';
export * from './path-safety';
export * from './pdf-image-exporter';
export * from './image-to-pdf';
export * from './pdf-compressor';
export * from './markdown-rich';
export * from './xml-safe';
export * from './subtitle-converter';
export * from './image-converter';
export * from './outline-pim-converter';
export * from './odf-converter';
export * from './data-converter';
