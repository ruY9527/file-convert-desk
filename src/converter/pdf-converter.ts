import { ConversionOptions } from '../types';
import * as fs from 'fs';

export class PDFConverter {
  async read(filePath: string): Promise<string> {
    const pdfjsLib = await import('pdfjs-dist');
    const data = new Uint8Array(fs.readFileSync(filePath));

    const loadingTask = pdfjsLib.getDocument({ data });
    const pdf = await loadingTask.promise;

    let fullText = '';

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => item.str)
        .join(' ');

      if (i > 1) {
        fullText += '\n\n';
      }
      fullText += pageText;
    }

    return fullText;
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

  // 将 PDF 每页渲染为 PNG 图片 Buffer
  private async renderPagesToImages(filePath: string): Promise<Buffer[]> {
    const { createCanvas } = await import('@napi-rs/canvas');
    const pdfjsLib = await import('pdfjs-dist');
    const data = new Uint8Array(fs.readFileSync(filePath));
    const pdf = await pdfjsLib.getDocument({ data }).promise;

    const images: Buffer[] = [];
    const scale = 2;

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale });

      const canvas = createCanvas(viewport.width, viewport.height);
      const context = canvas.getContext('2d');

      // pdfjs-dist 需要的 canvas 工厂接口
      await page.render({
        canvasContext: context as any,
        viewport
      }).promise;

      const pngBuffer = canvas.toBuffer('image/png');
      images.push(pngBuffer);
    }

    return images;
  }

  // 检测是否需要回退为图片模式，返回图片数组或 null
  private async getImagesIfNeeded(filePath: string, text: string): Promise<Buffer[] | null> {
    // 空文本（扫描件）或乱码文本，回退为图片
    if (this.isTextGarbled(text)) {
      try {
        return await this.renderPagesToImages(filePath);
      } catch (e) {
        console.error('PDF 渲染为图片失败:', e);
        return null;
      }
    }
    return null;
  }

  async toMarkdown(text: string, filePath?: string): Promise<Buffer> {
    // 如果有文件路径，检测是否需要图片回退
    if (filePath) {
      const images = await this.getImagesIfNeeded(filePath, text);
      if (images) {
        let markdown = '';
        for (let i = 0; i < images.length; i++) {
          const base64 = images[i].toString('base64');
          markdown += `![第 ${i + 1} 页](data:image/png;base64,${base64})\n\n`;
        }
        return Buffer.from(markdown.trim(), 'utf-8');
      }
    }

    const lines = text.split('\n');
    let markdown = '';

    for (const line of lines) {
      const trimmedLine = line.trim();

      if (this.isLikelyHeading(trimmedLine)) {
        markdown += `## ${trimmedLine}\n\n`;
      } else if (trimmedLine) {
        markdown += `${trimmedLine}\n\n`;
      }
    }

    return Buffer.from(markdown.trim(), 'utf-8');
  }

  async toHTML(text: string, filePath?: string): Promise<Buffer> {
    if (filePath) {
      const images = await this.getImagesIfNeeded(filePath, text);
      if (images) {
        let html = '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<title>转换结果</title>\n';
        html += '<style>body{font-family:sans-serif;max-width:800px;margin:0 auto;padding:20px}img{max-width:100%;height:auto;margin-bottom:20px;box-shadow:0 2px 8px rgba(0,0,0,0.1);border-radius:4px}</style>\n</head>\n<body>\n';
        for (let i = 0; i < images.length; i++) {
          const base64 = images[i].toString('base64');
          html += `<div><img src="data:image/png;base64,${base64}" alt="第 ${i + 1} 页" /></div>\n`;
        }
        html += '</body>\n</html>';
        return Buffer.from(html, 'utf-8');
      }
    }

    const lines = text.split('\n');
    let html = '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="UTF-8">\n<title>Converted Document</title>\n</head>\n<body>\n';

    for (const line of lines) {
      const trimmedLine = line.trim();

      if (this.isLikelyHeading(trimmedLine)) {
        html += `<h2>${this.escapeHtml(trimmedLine)}</h2>\n`;
      } else if (trimmedLine) {
        html += `<p>${this.escapeHtml(trimmedLine)}</p>\n`;
      }
    }

    html += '</body>\n</html>';
    return Buffer.from(html, 'utf-8');
  }

  async toDOCX(text: string, filePath?: string): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun, ImageRun, PageBreak } = await import('docx');

    if (filePath) {
      const images = await this.getImagesIfNeeded(filePath, text);
      if (images) {
        const children: any[] = [];
        for (let i = 0; i < images.length; i++) {
          children.push(new Paragraph({
            children: [
              new ImageRun({
                data: new Uint8Array(images[i]),
                transformation: { width: 600, height: 800 },
              }),
            ],
          }));
          if (i < images.length - 1) {
            children.push(new Paragraph({ children: [new PageBreak()] }));
          }
        }
        const doc = new Document({ sections: [{ children }] });
        return await Packer.toBuffer(doc);
      }
    }

    const lines = text.split('\n');
    const paragraphs = lines
      .filter(line => line.trim())
      .map(line => {
        const trimmedLine = line.trim();
        const isHeading = this.isLikelyHeading(trimmedLine);

        return new Paragraph({
          children: [
            new TextRun({
              text: trimmedLine,
              bold: isHeading,
              size: isHeading ? 32 : 24
            })
          ]
        });
      });

    const doc = new Document({
      sections: [{
        properties: {},
        children: paragraphs
      }]
    });

    return await Packer.toBuffer(doc);
  }

  async toText(text: string, filePath?: string): Promise<Buffer> {
    if (filePath) {
      const images = await this.getImagesIfNeeded(filePath, text);
      if (images) {
        return Buffer.from(`[扫描件PDF，共 ${images.length} 页，无法提取文本内容]`, 'utf-8');
      }
    }
    return Buffer.from(text, 'utf-8');
  }

  private isLikelyHeading(text: string): boolean {
    if (text.length > 100) return false;

    const words = text.split(/\s+/);
    if (words.length > 10) return false;

    const hasNumberPrefix = /^\d+[\.\)]\s/.test(text);
    const isAllCaps = text === text.toUpperCase() && /[A-Z]/.test(text);
    const hasSpecialChars = /^[\d\.\)]+\s/.test(text);

    return hasNumberPrefix || isAllCaps || hasSpecialChars;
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
