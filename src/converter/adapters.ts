import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  ConversionOptions,
  ConverterAdapter,
  FileFormat,
  HtmlToPdfRenderer,
  PdfHtmlOutput
} from '../types';
import { PDFConverter, PDFPrepared } from './pdf-converter';
import { DOCXConverter } from './docx-converter';
import { MarkdownConverter } from './markdown-converter';
import { HTMLConverter } from './html-converter';
import { TextConverter } from './text-converter';
import { UserFacingError } from './errors';

/** 核心五种文档格式之间可互相转换 */
const CORE_TARGETS: FileFormat[] = ['pdf', 'docx', 'md', 'html', 'txt'];
/** 可从文档内容提取表格或分章生成的扩展目标 */
const TABLE_TARGETS: FileFormat[] = ['csv', 'xlsx'];
const EPUB_TARGET: FileFormat[] = ['epub'];

export interface CoreReadResult {
  content: string | Buffer;
  docxHtml?: string;
  pdfPrepared?: PDFPrepared;
}

interface CoreDeps {
  pdf: PDFConverter;
  docx: DOCXConverter;
  markdown: MarkdownConverter;
  html: HTMLConverter;
  text: TextConverter;
}

/**
 * 读取核心五种源格式的统一中间内容。
 * - PDF 单次加载并保留 prepared（含必要的页面图片），供后续输出复用
 * - DOCX 按目标格式按需读取，避免 extractRawText 与 convertToHtml 重复解压
 */
async function readCoreInput(
  inputPath: string,
  source: FileFormat,
  options: ConversionOptions,
  deps: CoreDeps
): Promise<CoreReadResult> {
  if (source === 'pdf') {
    const pdfPrepared = await deps.pdf.prepare(inputPath, options.password);
    return { content: pdfPrepared.text, pdfPrepared };
  }
  if (source === 'docx') {
    const needsHtml = options.targetFormat === 'md' ||
      options.targetFormat === 'html' ||
      options.targetFormat === 'pdf' ||
      options.targetFormat === 'epub' ||
      options.targetFormat === 'csv' ||
      options.targetFormat === 'xlsx';
    if (needsHtml) {
      const docxHtml = await deps.docx.readAsHTML(inputPath);
      return { content: docxHtml, docxHtml };
    }
    return { content: await deps.docx.read(inputPath) };
  }
  if (source === 'md') return { content: await deps.markdown.read(inputPath) };
  if (source === 'html') return { content: await deps.html.read(inputPath) };
  return { content: await deps.text.read(inputPath) };
}

/** 将核心源内容转为用于扩展目标（EPUB / 表格）的 HTML 片段 */
async function coreContentToHtml(
  read: CoreReadResult,
  source: FileFormat,
  deps: CoreDeps
): Promise<string> {
  if (source === 'pdf') {
    return (await deps.pdf.toHTML(read.pdfPrepared || read.content as string)).toString('utf-8');
  }
  if (source === 'docx') {
    return read.docxHtml || read.content as string;
  }
  if (source === 'md') {
    return (await deps.markdown.toHTML(read.content as string)).toString('utf-8');
  }
  if (source === 'html') {
    return read.content as string;
  }
  return (await deps.text.toHTML(read.content as string)).toString('utf-8');
}

function createCoreAdapter(source: FileFormat, deps: CoreDeps): ConverterAdapter {
  const targets = [...CORE_TARGETS, ...TABLE_TARGETS, ...EPUB_TARGET];
  return {
    format: source,
    supportedTargets: source === 'md' ? [...targets, 'opml'] : targets,
    async convert(
      inputPath: string,
      targetFormat: FileFormat,
      options: ConversionOptions,
      _htmlToPdf?: HtmlToPdfRenderer
    ): Promise<Buffer | PdfHtmlOutput> {
      const read = await readCoreInput(inputPath, source, options, deps);
      const { content, docxHtml, pdfPrepared } = read;

      if (targetFormat === 'pdf') {
        let html: Buffer;
        if (source === 'md') html = await deps.markdown.toPDFHtml(content as string, options);
        else if (source === 'html') html = await deps.html.toPDFHtml(content as string, options);
        else if (source === 'docx') html = await deps.docx.toPDFHtml(docxHtml || content as string, options);
        else html = await deps.text.toPDFHtml(content as string, options);
        return { kind: 'pdf-html', html: html.toString('utf-8'), options };
      }

      if (targetFormat === 'docx') {
        if (source === 'pdf') return deps.pdf.toDOCX(pdfPrepared || content as string, undefined, options);
        if (source === 'md') return deps.markdown.toDOCX(content as string, options);
        if (source === 'html') return deps.html.toDOCX(content as string, options);
        return deps.text.toDOCX(content as string, options);
      }

      if (targetFormat === 'md') {
        if (source === 'pdf') return deps.pdf.toMarkdown(pdfPrepared || content as string);
        if (source === 'docx') return deps.docx.toMarkdown(docxHtml || content as string);
        if (source === 'html') return deps.html.toMarkdown(content as string);
        return deps.text.toMarkdown(content as string);
      }

      if (targetFormat === 'html') {
        if (source === 'pdf') return deps.pdf.toHTML(pdfPrepared || content as string);
        if (source === 'docx') return deps.docx.toHTML(docxHtml || content as string);
        if (source === 'md') return deps.markdown.toHTML(content as string);
        return deps.text.toHTML(content as string);
      }

      if (targetFormat === 'txt') {
        if (source === 'pdf') return deps.pdf.toText(pdfPrepared || content as string);
        if (source === 'docx') return deps.docx.toText(content as string);
        if (source === 'md') return deps.markdown.toText(content as string);
        if (source === 'html') return deps.html.toText(content as string);
        return Buffer.from(content as string, 'utf-8');
      }

      if (targetFormat === 'csv' || targetFormat === 'xlsx') {
        const { SpreadsheetConverter } = await import('./spreadsheet-converter');
        const html = await coreContentToHtml(read, source, deps);
        return await new SpreadsheetConverter().fromContent(html, 'html', targetFormat, options);
      }

      if (targetFormat === 'opml') {
        if (source !== 'md') throw new UserFacingError(`暂不支持将 ${source} 转换为 OPML`);
        const { markdownToOpml } = await import('./outline-pim-converter');
        return Buffer.from(markdownToOpml(content as string), 'utf-8');
      }

      if (targetFormat === 'epub') {
        const { EpubConverter } = await import('./epub-converter');
        const { getPdfMetadata } = await import('./pdf-tools');
        const html = await coreContentToHtml(read, source, deps);
        // PDF → EPUB 时保留源 PDF 的基本元信息（title / author），用户显式指定优先
        let inherited: { title?: string; author?: string } = {};
        if (source === 'pdf') {
          try {
            const meta = await getPdfMetadata(inputPath, options.password);
            inherited = { title: meta.title, author: meta.author };
          } catch {
            // 元数据读取失败不影响转换
          }
        }
        const epubOptions: ConversionOptions = {
          ...options,
          epubMeta: {
            title: options.epubMeta?.title || inherited.title || path.basename(inputPath, path.extname(inputPath)),
            author: options.epubMeta?.author || inherited.author,
            ...options.epubMeta
          }
        };
        return await new EpubConverter().generate(html, epubOptions);
      }

      throw new UserFacingError(`暂不支持将 ${source} 转换为 ${targetFormat}`);
    }
  };
}

/**
 * .eml 邮件适配器：离线解析为规范化 HTML 后，交给既有 HTML 转换链路输出 PDF/DOCX/MD/TXT/EPUB 等。
 */
function createEmlAdapter(deps: CoreDeps): ConverterAdapter {
  const htmlAdapter = createCoreAdapter('html', deps);
  return {
    format: 'eml',
    supportedTargets: [...CORE_TARGETS, ...TABLE_TARGETS, ...EPUB_TARGET],
    async convert(inputPath, targetFormat, options, htmlToPdf) {
      const { parseEmlFile } = await import('./eml-converter');
      const parsed = await parseEmlFile(inputPath);
      const tempHtml = path.join(os.tmpdir(), `fcd-eml-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
      fs.writeFileSync(tempHtml, parsed.html, 'utf-8');
      try {
        return await htmlAdapter.convert(tempHtml, targetFormat, options, htmlToPdf);
      } finally {
        try { fs.unlinkSync(tempHtml); } catch { /* 忽略清理失败 */ }
      }
    }
  };
}

/** 极简 RTF 文本提取：剥离组与控制字，保留段落与制表符，供既有文本链路继续转换 */
export function stripRtfControls(raw: string): string {
  return raw
    .replace(/\\par[d]?\b/g, '\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\u(-?\d+)\??/g, (_, code: string) => {
      const point = Number(code);
      return point > 0 && point <= 0x10FFFF ? String.fromCodePoint(point) : '';
    })
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-z]+-?\d*[ ]?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** .rtf 富文本适配器：规范化为纯文本后复用既有文本输出链路 */
function createRtfAdapter(deps: CoreDeps): ConverterAdapter {
  const textAdapter = createCoreAdapter('txt', deps);
  return {
    format: 'rtf',
    supportedTargets: [...CORE_TARGETS, ...TABLE_TARGETS, ...EPUB_TARGET],
    async convert(inputPath, targetFormat, options, htmlToPdf) {
      const { readTextWithEncoding } = await import('./text-encoding');
      const text = stripRtfControls(readTextWithEncoding(inputPath));
      const tempTxt = path.join(os.tmpdir(), `fcd-rtf-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
      fs.writeFileSync(tempTxt, text, 'utf-8');
      try {
        return await textAdapter.convert(tempTxt, targetFormat, options, htmlToPdf);
      } finally {
        try { fs.unlinkSync(tempTxt); } catch { /* 忽略清理失败 */ }
      }
    }
  };
}

/** 新格式适配器：对应转换库通过动态 import 按需加载 */
function createDynamicAdapter(source: FileFormat, supportedTargets: FileFormat[]): ConverterAdapter {
  return {
    format: source,
    supportedTargets,
    async convert(
      inputPath: string,
      targetFormat: FileFormat,
      options: ConversionOptions,
      _htmlToPdf?: HtmlToPdfRenderer
    ): Promise<Buffer | PdfHtmlOutput> {
      if (source === 'xlsx' || source === 'csv') {
        const { SpreadsheetConverter } = await import('./spreadsheet-converter');
        return await new SpreadsheetConverter().convert(inputPath, source, targetFormat, options);
      }
      if (source === 'pptx') {
        const { PPTXConverter } = await import('./pptx-converter');
        return await new PPTXConverter().convert(inputPath, targetFormat, options);
      }
      if (source === 'epub') {
        const { EpubConverter } = await import('./epub-converter');
        return await new EpubConverter().convert(inputPath, source, targetFormat, options);
      }
      throw new UserFacingError(`暂不支持格式：${source}`);
    }
  };
}

/** v3.1 新格式适配器：全部转换模块按源格式动态 import，保持冷启动轻量 */
function createV31Adapter(source: FileFormat, supportedTargets: FileFormat[]): ConverterAdapter {
  return {
    format: source,
    supportedTargets,
    async convert(
      inputPath: string,
      targetFormat: FileFormat,
      options: ConversionOptions,
      htmlToPdf?: HtmlToPdfRenderer
    ): Promise<Buffer | PdfHtmlOutput> {
      if (source === 'srt' || source === 'vtt') {
        const { SubtitleConverter } = await import('./subtitle-converter');
        return await new SubtitleConverter().convert(inputPath, source, targetFormat, options);
      }
      if (source === 'svg' || source === 'png' || source === 'jpg' || source === 'webp' || source === 'bmp') {
        const { ImageConverter } = await import('./image-converter');
        return await new ImageConverter().convert(inputPath, source, targetFormat, options);
      }
      if (source === 'opml' || source === 'ics' || source === 'vcf') {
        const { OutlinePimConverter } = await import('./outline-pim-converter');
        return await new OutlinePimConverter().convert(inputPath, source, targetFormat, options);
      }
      if (source === 'odt' || source === 'ods' || source === 'odp') {
        const { OdfConverter } = await import('./odf-converter');
        return await new OdfConverter().convert(inputPath, source, targetFormat, options);
      }
      if (source === 'csv' || source === 'xlsx') {
        if (targetFormat === 'json' || targetFormat === 'yaml' || targetFormat === 'xml' || targetFormat === 'tsv') {
          const { DataConverter } = await import('./data-converter');
          return await new DataConverter().convert(inputPath, source, targetFormat, options);
        }
        const { SpreadsheetConverter } = await import('./spreadsheet-converter');
        return await new SpreadsheetConverter().convert(inputPath, source, targetFormat, options, htmlToPdf);
      }
      if (source === 'json' || source === 'yaml' || source === 'xml' || source === 'tsv') {
        const { DataConverter } = await import('./data-converter');
        return await new DataConverter().convert(inputPath, source, targetFormat, options);
      }
      throw new UserFacingError(`暂不支持格式：${source}`);
    }
  };
}

/** 构建策略注册表：核心格式同步初始化，新格式依赖按需动态加载 */
export function createAdapterRegistry(): Map<FileFormat, ConverterAdapter> {
  const deps: CoreDeps = {
    pdf: new PDFConverter(),
    docx: new DOCXConverter(),
    markdown: new MarkdownConverter(),
    html: new HTMLConverter(),
    text: new TextConverter()
  };

  const registry = new Map<FileFormat, ConverterAdapter>();
  for (const format of CORE_TARGETS) {
    registry.set(format, createCoreAdapter(format, deps));
  }
  const DATA_DATA_TARGETS: FileFormat[] = ['json', 'yaml', 'xml', 'tsv', 'csv', 'xlsx', 'md', 'html', 'pdf'];
  const SHEET_EXTRA: FileFormat[] = ['json', 'yaml', 'xml', 'tsv'];
  registry.set('xlsx', createV31Adapter('xlsx', [...CORE_TARGETS, 'csv', 'xlsx', ...SHEET_EXTRA]));
  registry.set('csv', createV31Adapter('csv', [...CORE_TARGETS, 'csv', 'xlsx', ...SHEET_EXTRA]));
  registry.set('pptx', createDynamicAdapter('pptx', [...CORE_TARGETS]));
  registry.set('epub', createDynamicAdapter('epub', [...CORE_TARGETS]));
  registry.set('eml', createEmlAdapter(deps));
  registry.set('rtf', createRtfAdapter(deps));

  // v3.1 新格式矩阵（精确 supportedTargets，能力表直接驱动 UI）
  registry.set('srt', createV31Adapter('srt', ['vtt', 'txt', 'md', 'docx', 'pdf', 'html']));
  registry.set('vtt', createV31Adapter('vtt', ['srt', 'txt', 'md', 'docx', 'pdf', 'html']));
  const IMAGE_TARGETS: FileFormat[] = ['png', 'jpg', 'webp', 'bmp', 'pdf'];
  for (const image of ['png', 'jpg', 'webp', 'bmp', 'svg'] as FileFormat[]) {
    registry.set(image, createV31Adapter(image, IMAGE_TARGETS));
  }
  registry.set('opml', createV31Adapter('opml', ['md', 'html', 'pdf', 'docx', 'txt']));
  registry.set('ics', createV31Adapter('ics', ['csv', 'xlsx', 'html', 'pdf']));
  registry.set('vcf', createV31Adapter('vcf', ['csv', 'xlsx', 'html', 'pdf']));
  registry.set('odt', createV31Adapter('odt', ['docx', 'pdf', 'md', 'html', 'txt']));
  registry.set('ods', createV31Adapter('ods', ['xlsx', 'csv', 'md', 'html', 'pdf', 'json', 'yaml', 'xml', 'tsv']));
  registry.set('odp', createV31Adapter('odp', ['md', 'html', 'pdf', 'docx', 'txt']));
  for (const dataFormat of ['json', 'yaml', 'xml', 'tsv'] as FileFormat[]) {
    registry.set(dataFormat, createV31Adapter(dataFormat, DATA_DATA_TARGETS));
  }
  return registry;
}

/** 动态能力表：源格式 → 可输出目标格式（不含源格式自身） */
export function getCapabilityTable(
  registry: Map<FileFormat, ConverterAdapter>
): Record<FileFormat, FileFormat[]> {
  const table = {} as Record<FileFormat, FileFormat[]>;
  for (const [format, adapter] of registry) {
    table[format] = adapter.supportedTargets.filter(target => target !== format);
  }
  return table;
}

/** 所有支持作为输入源的格式 */
export function getInputFormats(registry: Map<FileFormat, ConverterAdapter>): FileFormat[] {
  return Array.from(registry.keys());
}

/** 所有支持作为输出目标的格式 */
export function getOutputFormats(registry: Map<FileFormat, ConverterAdapter>): FileFormat[] {
  const set = new Set<FileFormat>();
  for (const adapter of registry.values()) {
    adapter.supportedTargets.forEach(target => set.add(target));
  }
  return Array.from(set);
}
