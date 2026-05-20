import { FileFormat, FileInfo, ConversionOptions, ConversionResult, ConversionCallback } from '../types';
import { PDFConverter } from './pdf-converter';
import { DOCXConverter } from './docx-converter';
import { MarkdownConverter } from './markdown-converter';
import { HTMLConverter } from './html-converter';
import { TextConverter } from './text-converter';
import * as path from 'path';
import * as fs from 'fs';

export class FileConverter {
  private pdfConverter: PDFConverter;
  private docxConverter: DOCXConverter;
  private markdownConverter: MarkdownConverter;
  private htmlConverter: HTMLConverter;
  private textConverter: TextConverter;

  constructor() {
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

      const inputFormat = this.detectFormat(inputPath);
      const fileInfo: FileInfo = {
        path: inputPath,
        name: path.basename(inputPath),
        format: inputFormat,
        size: fs.statSync(inputPath).size
      };

      onProgress?.({ status: 'reading', progress: 20, message: '正在解析文件...' });

      const outputPath = this.getOutputPath(inputPath, options);

      onProgress?.({ status: 'converting', progress: 40, message: '正在转换...' });

      let content: string | Buffer;
      let docxHtml: string | undefined;

      if (inputFormat === 'pdf') {
        content = await this.pdfConverter.read(inputPath);
      } else if (inputFormat === 'docx') {
        content = await this.docxConverter.read(inputPath);
        // 同时读取 HTML 版本，用于格式转换（避免纯文本→HTML 的信息丢失）
        docxHtml = await this.docxConverter.readAsHTML(inputPath);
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
        output = await this.convertToPDF(content, inputFormat, options, docxHtml);
      } else if (options.targetFormat === 'docx') {
        output = await this.convertToDOCX(content, inputFormat, options, inputPath);
      } else if (options.targetFormat === 'md') {
        output = await this.convertToMarkdown(content, inputFormat, inputPath, docxHtml);
      } else if (options.targetFormat === 'html') {
        output = await this.convertToHTML(content, inputFormat, inputPath, docxHtml);
      } else {
        output = await this.convertToText(content, inputFormat, inputPath);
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
        error: this.getUserFriendlyError(errorMessage),
        duration: Date.now() - startTime
      };
    }
  }

  private detectFormat(filePath: string): FileFormat {
    const ext = path.extname(filePath).toLowerCase();
    const formatMap: Record<string, FileFormat> = {
      '.pdf': 'pdf',
      '.doc': 'docx',
      '.docx': 'docx',
      '.md': 'md',
      '.markdown': 'md',
      '.html': 'html',
      '.htm': 'html',
      '.txt': 'txt'
    };
    return formatMap[ext] || 'txt';
  }

  private getOutputPath(inputPath: string, options: ConversionOptions): string {
    const dir = options.outputDir || path.dirname(inputPath);
    const ext = `.${options.targetFormat}`;
    const baseName = options.filename || path.basename(inputPath, path.extname(inputPath));
    return path.join(dir, `${baseName}${ext}`);
  }

  private async convertToPDF(content: string | Buffer, inputFormat: FileFormat, options: ConversionOptions, docxHtml?: string): Promise<Buffer> {
    if (inputFormat === 'md') {
      return this.markdownConverter.toPDF(content as string, options);
    } else if (inputFormat === 'html') {
      return this.htmlConverter.toPDF(content as string, options);
    } else if (inputFormat === 'docx') {
      return this.docxConverter.toPDF(docxHtml || content as string, options);
    } else {
      return this.textConverter.toPDF(content as string, options);
    }
  }

  private async convertToDOCX(content: string | Buffer, inputFormat: FileFormat, options: ConversionOptions, inputPath?: string): Promise<Buffer> {
    if (inputFormat === 'pdf') {
      return this.pdfConverter.toDOCX(content as string, inputPath);
    } else if (inputFormat === 'md') {
      return this.markdownConverter.toDOCX(content as string);
    } else if (inputFormat === 'html') {
      return this.htmlConverter.toDOCX(content as string);
    } else {
      return this.textConverter.toDOCX(content as string);
    }
  }

  private async convertToMarkdown(content: string | Buffer, inputFormat: FileFormat, inputPath?: string, docxHtml?: string): Promise<Buffer> {
    if (inputFormat === 'pdf') {
      return this.pdfConverter.toMarkdown(content as string, inputPath);
    } else if (inputFormat === 'docx') {
      return this.docxConverter.toMarkdown(docxHtml || content as string);
    } else if (inputFormat === 'html') {
      return this.htmlConverter.toMarkdown(content as string);
    } else {
      return this.textConverter.toMarkdown(content as string);
    }
  }

  private async convertToHTML(content: string | Buffer, inputFormat: FileFormat, inputPath?: string, docxHtml?: string): Promise<Buffer> {
    if (inputFormat === 'pdf') {
      return this.pdfConverter.toHTML(content as string, inputPath);
    } else if (inputFormat === 'docx') {
      return this.docxConverter.toHTML(docxHtml || content as string);
    } else if (inputFormat === 'md') {
      return this.markdownConverter.toHTML(content as string);
    } else {
      return this.textConverter.toHTML(content as string);
    }
  }

  private async convertToText(content: string | Buffer, inputFormat: FileFormat, inputPath?: string): Promise<Buffer> {
    if (inputFormat === 'pdf') {
      return this.pdfConverter.toText(content as string, inputPath);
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
