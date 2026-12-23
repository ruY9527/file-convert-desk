import * as fs from 'fs';
import { ConversionOptions } from '../types';
import { PdfTextBlock, blocksToText, buildPdfLayoutBlocks, textToBlocks, toTextItems } from './pdf-layout';
import { PdfPasswordError, classifyPdfPasswordError } from './pdf-password';
import { loadPdfJs } from './dynamic-import';
import { ensureCanvasGlobals } from './canvas-env';
import { buildTableRow } from './markdown-table';

export interface PDFPageImage {
  data: Buffer;
  /** 渲染时的 viewport 宽高（scale=2），用于保持原始宽高比 */
  width: number;
  height: number;
}

export interface PDFPrepared {
  text: string;
  /** 带标题层级与段落空行的结构，供各目标格式复用 */
  blocks: PdfTextBlock[];
  images: PDFPageImage[] | null;
}

export class PDFConverter {
  /** 单次加载 PDF：提取文本与版面结构，必要时渲染页面，最后 destroy 释放资源 */
  async prepare(filePath: string, password?: string): Promise<PDFPrepared> {
    // 先读文件再加载 pdfjs：文件不存在时无需付出加载成本（也避免 Jest 中 ESM 解析噪音）
    const data = new Uint8Array(fs.readFileSync(filePath));
    const pdfjsLib = await loadPdfJs();

    let pdf: any;
    try {
      pdf = await pdfjsLib.getDocument({ data, password }).promise;
    } catch (error) {
      const passwordCode = classifyPdfPasswordError(error);
      if (passwordCode) throw new PdfPasswordError(passwordCode);
      throw error;
    }

    try {
      const { text, blocks } = await this.extractStructured(pdf);
      const images = this.isTextGarbled(text) ? await this.renderPages(pdf) : null;
      return { text, blocks, images };
    } finally {
      await pdf.destroy();
    }
  }

  /** 兼容旧调用：只有字符串 + 文件路径时走单次加载流程 */
  private async resolvePrepared(input: string | PDFPrepared, filePath?: string): Promise<PDFPrepared> {
    if (typeof input !== 'string') return input;
    if (filePath) return this.prepare(filePath);
    const blocks = textToBlocks(input);
    return { text: input, blocks, images: null };
  }

  /** 基于坐标与字号还原文本行、空行和标题层级 */
  private async extractStructured(pdf: any): Promise<{ text: string; blocks: PdfTextBlock[] }> {
    const allBlocks: PdfTextBlock[] = [];

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const pageBlocks = buildPdfLayoutBlocks(toTextItems(textContent.items), viewport.width, viewport.height);
      if (i > 1 && pageBlocks.length > 0 && allBlocks.length > 0) {
        pageBlocks[0] = { ...pageBlocks[0], blankLinesBefore: 1 };
      }
      allBlocks.push(...pageBlocks);
    }

    return { text: blocksToText(allBlocks), blocks: allBlocks };
  }

  private isTextGarbled(text: string): boolean {
    if (!text || text.trim().length === 0) return true;
    const cleaned = text.replace(/\s+/g, '');
    if (cleaned.length === 0) return true;

    let garbledCount = 0;
    for (const char of cleaned) {
      const code = char.charCodeAt(0);
      if ((code >= 0xE000 && code <= 0xF8FF) || code === 0xFFFD || (code < 0x20 && code !== 0x0A && code !== 0x0D && code !== 0x09)) {
        garbledCount++;
      }
    }
    return garbledCount / cleaned.length > 0.3;
  }

  /** 将 PDF 每页渲染为 PNG 图片，并记录 viewport 宽高 */
  private async renderPages(pdf: any): Promise<PDFPageImage[]> {
    const { createCanvas } = await ensureCanvasGlobals();
    const images: PDFPageImage[] = [];
    const scale = 2;

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale });

      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext('2d');

      // pdfjs-dist 需要的 canvas 工厂接口
      await page.render({
        canvasContext: context as any,
        viewport
      }).promise;

      images.push({
        data: canvas.toBuffer('image/png'),
        width: viewport.width,
        height: viewport.height
      });
    }

    return images;
  }

  private imageMarkdown(images: PDFPageImage[]): string {
    return images
      .map((image, i) => `![第 ${i + 1} 页](data:image/png;base64,${image.data.toString('base64')})`)
      .join('\n\n');
  }

  private imageHtml(images: PDFPageImage[]): string {
    return images
      .map((image, i) => `<div><img src="data:image/png;base64,${image.data.toString('base64')}" alt="第 ${i + 1} 页" /></div>`)
      .join('\n');
  }

  async toMarkdown(input: string | PDFPrepared, filePath?: string): Promise<Buffer> {
    const prepared = await this.resolvePrepared(input, filePath);
    if (prepared.images) {
      return Buffer.from(this.imageMarkdown(prepared.images), 'utf-8');
    }

    let markdown = '';
    for (const block of prepared.blocks) {
      if (!block.text && !block.table) {
        if (markdown) markdown += '\n';
        continue;
      }
      if (block.blankLinesBefore > 0 && markdown) markdown += '\n';
      if (block.table) {
        const rows = block.table.rows;
        if (rows.length > 0) {
          const cols = Math.max(...rows.map(row => row.length));
          markdown += this.markdownTable(rows, cols) + '\n\n';
        }
      } else {
        markdown += block.level > 0
          ? `${'#'.repeat(block.level)} ${block.text}\n\n`
          : `${block.text}\n\n`;
      }
    }
    return Buffer.from(markdown.trim(), 'utf-8');
  }

  async toHTML(input: string | PDFPrepared, filePath?: string): Promise<Buffer> {
    const prepared = await this.resolvePrepared(input, filePath);
    if (prepared.images) {
      return Buffer.from(`<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>转换结果</title>
<style>body{font-family:sans-serif;max-width:800px;margin:0 auto;padding:20px}img{max-width:100%;height:auto;margin-bottom:20px;box-shadow:0 2px 8px rgba(0,0,0,0.1);border-radius:4px}</style>
</head>
<body>
${this.imageHtml(prepared.images)}
</body>
</html>`, 'utf-8');
    }

    let html = '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="UTF-8">\n<title>Converted Document</title>\n</head>\n<body>\n';
    for (const block of prepared.blocks) {
      if (block.table) {
        const rows = block.table.rows;
        html += '<table>\n' + rows.map((row, index) =>
          `<tr>${row.map(cell => index === 0 ? `<th>${this.escapeHtml(cell)}</th>` : `<td>${this.escapeHtml(cell)}</td>`).join('')}</tr>`
        ).join('\n') + '\n</table>\n';
        continue;
      }
      if (!block.text) continue;
      const escaped = this.escapeHtml(block.text);
      html += block.level > 0
        ? `<h${block.level}>${escaped}</h${block.level}>\n`
        : `<p>${escaped}</p>\n`;
    }
    html += '</body>\n</html>';
    return Buffer.from(html, 'utf-8');
  }

  async toDOCX(input: string | PDFPrepared, filePath?: string, options?: ConversionOptions): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun, ImageRun, PageBreak, HeadingLevel } = await import('docx');
    const { docxBodyParagraphStyle, docxNonBodyParagraphStyle, docxRunStyle } = await import('./docx-style');
    const style = options?.docxStyle;
    const runDefaults = docxRunStyle(style);
    const bodyPara = docxBodyParagraphStyle(style);
    const nonBodyPara = docxNonBodyParagraphStyle(style);
    const prepared = await this.resolvePrepared(input, filePath);

    if (prepared.images) {
      const children: any[] = [];
      const maxWidth = 602; // A4 可用宽度（约 6.27 英寸 @96dpi）

      prepared.images.forEach((image, i) => {
        const displayWidth = Math.min(maxWidth, image.width);
        const displayHeight = image.width > 0
          ? Math.round(image.height * (displayWidth / image.width))
          : Math.round(image.height);

        children.push(new Paragraph({
          children: [
            new ImageRun({
              data: new Uint8Array(image.data),
              transformation: { width: displayWidth, height: displayHeight }
            })
          ]
        }));

        if (i < prepared.images!.length - 1) {
          children.push(new Paragraph({ children: [new PageBreak()] }));
        }
      });

      const doc = new Document({ sections: [{ children }] });
      return await Packer.toBuffer(doc);
    }

    const { Table, TableRow, TableCell, WidthType } = await import('docx');
    const headingLevels = [undefined, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
    const children: any[] = [];
    for (const block of prepared.blocks) {
      if (block.table && block.table.rows.length > 0) {
        const cols = Math.max(...block.table.rows.map(row => row.length));
        children.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: block.table.rows.map((row, rowIndex) => new TableRow({
            children: Array.from({ length: cols }, (_, colIndex) => new TableCell({
              children: [new Paragraph({
                children: [new TextRun({
                  ...runDefaults,
                  text: row[colIndex] || '',
                  bold: rowIndex === 0
                })]
              })]
            }))
          }))
        }));
        continue;
      }
      if (!block.text) continue;
      children.push(new Paragraph({
        heading: headingLevels[block.level],
        ...(block.level > 0 ? nonBodyPara : bodyPara),
        children: [new TextRun({
          ...runDefaults,
          text: block.text,
          bold: block.level > 0,
          size: block.level > 0 ? 32 - block.level * 2 : (style?.fontSize ? runDefaults.size : 24)
        })]
      }));
    }

    const doc = new Document({ sections: [{ properties: {}, children }] });
    return await Packer.toBuffer(doc);
  }

  async toText(input: string | PDFPrepared, filePath?: string): Promise<Buffer> {
    const prepared = await this.resolvePrepared(input, filePath);
    if (prepared.images) {
      return Buffer.from(`[扫描件PDF，共 ${prepared.images.length} 页，无法提取文本内容]`, 'utf-8');
    }
    return Buffer.from(prepared.text, 'utf-8');
  }

  private markdownTable(rows: string[][], cols: number): string {
    const lines = [buildTableRow(rows[0] || [])];
    lines.push(`| ${Array.from({ length: cols }, () => '---').join(' | ')} |`);
    for (let i = 1; i < rows.length; i += 1) {
      const padded = Array.from({ length: cols }, (_, col) => rows[i][col] || '');
      lines.push(buildTableRow(padded));
    }
    return lines.join('\n');
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
