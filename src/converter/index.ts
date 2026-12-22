import { FileFormat, ConversionOptions, ConversionResult, ConversionCallback, HtmlToPdfRenderer } from '../types';
import { PDFConverter, PDFPrepared } from './pdf-converter';
import { PdfPasswordError } from './pdf-password';
import { DOCXConverter } from './docx-converter';
import { MarkdownConverter } from './markdown-converter';
import { HTMLConverter } from './html-converter';
import { TextConverter } from './text-converter';
import * as path from 'path';
import * as fs from 'fs';

/** 可直接展示给用户的错误（无需再包装成通用提示） */
export class UserFacingError extends Error {
  readonly userFriendly = true;
}

const unsupportedDocMessage = '暂不支持旧版 .doc 二进制格式，请先用 Word/WPS 另存为 .docx 后再转换';

/** 统一的文件格式检测：.doc 为二进制 OLE2 格式，不在支持范围内 */
export function detectFormat(filePath: string): FileFormat {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.doc') {
    throw new UserFacingError(unsupportedDocMessage);
  }
  const formatMap: Record<string, FileFormat> = {
    '.pdf': 'pdf',
    '.docx': 'docx',
    '.md': 'md',
    '.markdown': 'md',
    '.html': 'html',
    '.htm': 'html',
    '.txt': 'txt'
  };
  return formatMap[ext] || 'txt';
}

/** 目标文件已存在且用户选择“覆盖确认”策略时抛出，由前端弹窗确认后重试 */
export class OverwriteConfirmError extends Error {
  readonly code = 'OVERWRITE_CONFIRM_REQUIRED' as const;
  constructor(readonly candidatePath: string) {
    super(`已存在同名文件：${candidatePath}，是否覆盖？`);
  }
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
  if (baseName.toLowerCase().endsWith(ext)) {
    baseName = baseName.slice(0, -ext.length);
  }
  if (!baseName) baseName = inputBase;

  const outputDir = options.outputDir || path.dirname(inputPath);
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

export class FileConverter {
  private pdfConverter: PDFConverter;
  private docxConverter: DOCXConverter;
  private markdownConverter: MarkdownConverter;
  private htmlConverter: HTMLConverter;
  private textConverter: TextConverter;
  private htmlToPdfRenderer?: HtmlToPdfRenderer;

  constructor(renderer?: HtmlToPdfRenderer) {
    this.htmlToPdfRenderer = renderer;
    this.pdfConverter = new PDFConverter();
    this.docxConverter = new DOCXConverter();
    this.markdownConverter = new MarkdownConverter();
    this.htmlConverter = new HTMLConverter();
    this.textConverter = new TextConverter();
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

      onProgress?.({ status: 'reading', progress: 20, message: '正在解析文件...' });

      const outputPath = getOutputPath(inputPath, options);

      onProgress?.({ status: 'converting', progress: 40, message: '正在转换...' });

      let content: string | Buffer;
      let docxHtml: string | undefined;
      let pdfPrepared: PDFPrepared | undefined;

      if (inputFormat === 'pdf') {
        pdfPrepared = await this.pdfConverter.prepare(inputPath, options.password);
        content = pdfPrepared.text;
      } else if (inputFormat === 'docx') {
        // 按目标格式按需读取，避免 extractRawText 与 convertToHtml 重复解压 docx
        const needsHtml = options.targetFormat === 'md' || options.targetFormat === 'html' || options.targetFormat === 'pdf';
        if (needsHtml) {
          docxHtml = await this.docxConverter.readAsHTML(inputPath);
          content = docxHtml;
        } else {
          content = await this.docxConverter.read(inputPath);
        }
      } else if (inputFormat === 'md') {
        content = await this.markdownConverter.read(inputPath);
      } else if (inputFormat === 'html') {
        content = await this.htmlConverter.read(inputPath);
      } else {
        content = await this.textConverter.read(inputPath);
      }

      onProgress?.({ status: 'converting', progress: 60, message: '正在生成目标格式...' });

      let output: Buffer;

      if (options.targetFormat === 'pdf') {
        if (!this.htmlToPdfRenderer) {
          throw new UserFacingError('当前环境不支持静默导出 PDF，请在桌面应用中使用 PDF 导出');
        }
        const pdfHtml = await this.convertToPDFHtml(content, inputFormat, options, docxHtml);
        output = await this.htmlToPdfRenderer(pdfHtml.toString('utf-8'), options);
      } else if (options.targetFormat === 'docx') {
        output = await this.convertToDOCX(content, inputFormat, options, pdfPrepared);
      } else if (options.targetFormat === 'md') {
        output = await this.convertToMarkdown(content, inputFormat, pdfPrepared, docxHtml);
      } else if (options.targetFormat === 'html') {
        output = await this.convertToHTML(content, inputFormat, pdfPrepared, docxHtml);
      } else {
        output = await this.convertToText(content, inputFormat, pdfPrepared);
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
        duration: Date.now() - startTime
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

  private async convertToPDFHtml(content: string | Buffer, inputFormat: FileFormat, options: ConversionOptions, docxHtml?: string): Promise<Buffer> {
    if (inputFormat === 'md') {
      return this.markdownConverter.toPDFHtml(content as string, options);
    } else if (inputFormat === 'html') {
      return this.htmlConverter.toPDFHtml(content as string, options);
    } else if (inputFormat === 'docx') {
      return this.docxConverter.toPDFHtml(docxHtml || content as string, options);
    } else {
      return this.textConverter.toPDFHtml(content as string, options);
    }
  }

  private async convertToDOCX(content: string | Buffer, inputFormat: FileFormat, options: ConversionOptions, pdfPrepared?: PDFPrepared): Promise<Buffer> {
    if (inputFormat === 'pdf') {
      return this.pdfConverter.toDOCX(pdfPrepared || content as string);
    } else if (inputFormat === 'md') {
      return this.markdownConverter.toDOCX(content as string);
    } else if (inputFormat === 'html') {
      return this.htmlConverter.toDOCX(content as string);
    } else {
      return this.textConverter.toDOCX(content as string);
    }
  }

  private async convertToMarkdown(content: string | Buffer, inputFormat: FileFormat, pdfPrepared?: PDFPrepared, docxHtml?: string): Promise<Buffer> {
    if (inputFormat === 'pdf') {
      return this.pdfConverter.toMarkdown(pdfPrepared || content as string);
    } else if (inputFormat === 'docx') {
      return this.docxConverter.toMarkdown(docxHtml || content as string);
    } else if (inputFormat === 'html') {
      return this.htmlConverter.toMarkdown(content as string);
    } else {
      return this.textConverter.toMarkdown(content as string);
    }
  }

  private async convertToHTML(content: string | Buffer, inputFormat: FileFormat, pdfPrepared?: PDFPrepared, docxHtml?: string): Promise<Buffer> {
    if (inputFormat === 'pdf') {
      return this.pdfConverter.toHTML(pdfPrepared || content as string);
    } else if (inputFormat === 'docx') {
      return this.docxConverter.toHTML(docxHtml || content as string);
    } else if (inputFormat === 'md') {
      return this.markdownConverter.toHTML(content as string);
    } else {
      return this.textConverter.toHTML(content as string);
    }
  }

  private async convertToText(content: string | Buffer, inputFormat: FileFormat, pdfPrepared?: PDFPrepared): Promise<Buffer> {
    if (inputFormat === 'pdf') {
      return this.pdfConverter.toText(pdfPrepared || content as string);
    } else if (inputFormat === 'docx') {
      return this.docxConverter.toText(content as string);
    } else if (inputFormat === 'md') {
      return this.markdownConverter.toText(content as string);
    } else if (inputFormat === 'html') {
      return this.htmlConverter.toText(content as string);
    } else {
      return Buffer.from(content as string, 'utf-8');
    }
  }

  private getUserFriendlyError(error: string): string {
    if (error.includes('password') || error.includes('encrypted')) {
      return '这个文件有密码保护，请输入密码';
    }
    if (error.includes('corrupt') || error.includes('invalid')) {
      return '文件打不开，可能已经损坏。建议用创建这个文件的软件重新保存一次';
    }
    if (error.includes('not found') || error.includes('ENOENT')) {
      return '找不到文件，请确认文件存在';
    }
    if (error.includes('disk') || error.includes('space')) {
      return '磁盘空间不够了，请清理一些空间后重试';
    }
    return '转换过程中出现问题，请重试';
  }
}

export * from './pdf-converter';
export * from './pdf-layout';
export * from './pdf-password';
export * from './docx-converter';
export * from './markdown-converter';
export * from './html-converter';
export * from './text-converter';
