import { FileFormat, ConversionOptions, ConversionResult, ConversionCallback, HtmlToPdfRenderer } from '../types';
import { PDFConverter, PDFPrepared } from './pdf-converter';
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

/**
 * 计算输出路径。outputPath 为完整目标路径，outputDir 为目录，filename 为不含扩展名的文件名。
 * 源路径与目标路径相同时自动改名，避免覆盖源文件。
 */
export function getOutputPath(inputPath: string, options: ConversionOptions): string {
  const ext = `.${options.targetFormat}`;
  const inputBase = path.basename(inputPath, path.extname(inputPath));
  let baseName = options.filename || inputBase;
  if (baseName.toLowerCase().endsWith(ext)) {
    baseName = baseName.slice(0, -ext.length);
  }
  if (!baseName) baseName = inputBase;

  const outputDir = options.outputDir || path.dirname(inputPath);
  let outputPath: string;

  if (options.outputPath) {
    const target = options.outputPath.trim();
    if (/[\\/]$/.test(target)) {
      // 以分隔符结尾，视为目录
      outputPath = path.join(target, `${baseName}${ext}`);
    } else {
      const resolved = path.isAbsolute(target) ? target : path.resolve(outputDir, target);
      outputPath = path.extname(resolved).toLowerCase() === ext
        ? resolved
        : `${resolved}${ext}`;
    }
  } else {
    outputPath = path.join(outputDir, `${baseName}${ext}`);
  }

  // 防覆盖：Windows 大小写不敏感，统一规范化后比较
  if (path.resolve(outputPath).toLowerCase() === path.resolve(inputPath).toLowerCase()) {
    let index = 1;
    let renamed: string;
    do {
      const suffix = index === 1 ? '' : `-${index}`;
      renamed = path.join(path.dirname(outputPath), `${baseName}_converted${suffix}${ext}`);
      index += 1;
    } while (
      path.resolve(renamed).toLowerCase() === path.resolve(inputPath).toLowerCase() ||
      fs.existsSync(renamed)
    );
    outputPath = renamed;
  }

  return outputPath;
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
        pdfPrepared = await this.pdfConverter.prepare(inputPath);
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
export * from './docx-converter';
export * from './markdown-converter';
export * from './html-converter';
export * from './text-converter';
