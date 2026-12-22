import * as fs from 'fs';

export interface PDFPageImage {
  data: Buffer;
  /** 渲染时的 viewport 宽高（scale=2），用于保持原始宽高比 */
  width: number;
  height: number;
}

export interface PDFPrepared {
  text: string;
  images: PDFPageImage[] | null;
}

export class PDFConverter {
  /** 单次加载 PDF：提取文本，必要时渲染页面，最后 destroy 释放资源 */
  async prepare(filePath: string): Promise<PDFPrepared> {
    const pdfjsLib = await import('pdfjs-dist');
    const data = new Uint8Array(fs.readFileSync(filePath));
    const pdf = await pdfjsLib.getDocument({ data }).promise;

    try {
      const text = await this.extractText(pdf);
      const images = this.isTextGarbled(text) ? await this.renderPages(pdf) : null;
      return { text, images };
    } finally {
      await pdf.destroy();
    }
  }

  /** 兼容旧调用：只有字符串 + 文件路径时走单次加载流程 */
  private async resolvePrepared(input: string | PDFPrepared, filePath?: string): Promise<PDFPrepared> {
    if (typeof input !== 'string') return input;
    return filePath ? this.prepare(filePath) : { text: input, images: null };
  }

  private async extractText(pdf: any): Promise<string> {
    let fullText = '';

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      let pageText = '';
      let lastY: number | null = null;

      for (const item of textContent.items as any[]) {
        if (!item || typeof item.str !== 'string') continue;

        const y = Array.isArray(item.transform) ? item.transform[5] : undefined;
        const changedLine = typeof y === 'number' && lastY !== null && Math.abs(lastY - y) > 3;
        if (pageText && (changedLine || item.hasEOL)) {
          pageText += '\n';
        }

        pageText += item.str;

        if (item.hasEOL) {
          pageText += '\n';
          lastY = null;
        } else if (typeof y === 'number') {
          lastY = y;
        }
      }

      if (i > 1) fullText += '\n\n';
      fullText += pageText.trimEnd();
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

  /** 将 PDF 每页渲染为 PNG 图片，并记录 viewport 宽高 */
  private async renderPages(pdf: any): Promise<PDFPageImage[]> {
    const { createCanvas } = await import('@napi-rs/canvas');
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
    for (const line of prepared.text.split('\n')) {
      const trimmedLine = line.trim();
      if (this.isLikelyHeading(trimmedLine)) {
        markdown += `## ${trimmedLine}\n\n`;
      } else if (trimmedLine) {
        markdown += `${trimmedLine}\n\n`;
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
    for (const line of prepared.text.split('\n')) {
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

  async toDOCX(input: string | PDFPrepared, filePath?: string): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun, ImageRun, PageBreak } = await import('docx');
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

    const paragraphs = prepared.text
      .split('\n')
      .filter(line => line.trim())
      .map(line => {
        const trimmedLine = line.trim();
        const isHeading = this.isLikelyHeading(trimmedLine);
        return new Paragraph({
          children: [new TextRun({
            text: trimmedLine,
            bold: isHeading,
            size: isHeading ? 32 : 24
          })]
        });
      });

    const doc = new Document({ sections: [{ properties: {}, children: paragraphs }] });
    return await Packer.toBuffer(doc);
  }

  async toText(input: string | PDFPrepared, filePath?: string): Promise<Buffer> {
    const prepared = await this.resolvePrepared(input, filePath);
    if (prepared.images) {
      return Buffer.from(`[扫描件PDF，共 ${prepared.images.length} 页，无法提取文本内容]`, 'utf-8');
    }
    return Buffer.from(prepared.text, 'utf-8');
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
