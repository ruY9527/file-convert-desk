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

  async toMarkdown(text: string): Promise<Buffer> {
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

  async toHTML(text: string): Promise<Buffer> {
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

  async toDOCX(text: string): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun } = await import('docx');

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

  async toText(text: string): Promise<Buffer> {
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
