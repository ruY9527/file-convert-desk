import { ConversionOptions } from '../types';
import { readTextWithEncoding } from './text-encoding';
import { sanitizeHtml } from './html-sanitize';

export class TextConverter {
  async read(filePath: string): Promise<string> {
    return readTextWithEncoding(filePath);
  }

  async toHTML(text: string): Promise<Buffer> {
    const paragraphs = text.split(/\n\s*\n/);

    let html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Converted Document</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; color: #333; }
    p { margin-bottom: 1em; }
    pre { background: #f6f8fa; padding: 16px; border-radius: 6px; overflow-x: auto; white-space: pre-wrap; }
  </style>
</head>
<body>
`;

    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (trimmed) {
        const escaped = this.escapeHtml(trimmed);
        if (this.isLikelyCodeBlock(trimmed)) {
          html += `<pre><code>${escaped}</code></pre>\n`;
        } else {
          html += `<p>${escaped.replace(/\n/g, '<br>')}</p>\n`;
        }
      }
    }

    html += '</body>\n</html>';
    return Buffer.from(html, 'utf-8');
  }

  async toMarkdown(text: string): Promise<Buffer> {
    const paragraphs = text.split(/\n\s*\n/);

    let markdown = '';

    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (trimmed) {
        if (this.isLikelyCodeBlock(trimmed)) {
          markdown += `\`\`\`\n${trimmed}\n\`\`\`\n\n`;
        } else if (this.isLikelyHeading(trimmed)) {
          markdown += `## ${trimmed}\n\n`;
        } else if (this.isListItem(trimmed)) {
          const lines = trimmed.split('\n');
          for (const line of lines) {
            const trimmedLine = line.trim();
            if (trimmedLine.startsWith('-') || trimmedLine.startsWith('*') || trimmedLine.startsWith('+')) {
              markdown += `${trimmedLine}\n`;
            } else if (/^\d+\./.test(trimmedLine)) {
              markdown += `${trimmedLine}\n`;
            } else {
              markdown += `- ${trimmedLine}\n`;
            }
          }
          markdown += '\n';
        } else {
          markdown += `${trimmed}\n\n`;
        }
      }
    }

    return Buffer.from(markdown.trim(), 'utf-8');
  }

  /** 生成带打印样式的 HTML，由 Electron 主进程渲染为真正的 PDF */
  async toPDFHtml(text: string, options?: ConversionOptions): Promise<Buffer> {
    const pageSize = options?.pageSize || 'A4';
    const margins = options?.margins || 'normal';

    const marginMap = {
      narrow: '0.5in',
      normal: '1in',
      wide: '1.5in'
    };

    const paragraphs = text.split(/\n\s*\n/);

    let htmlContent = '';
    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (trimmed) {
        const escaped = this.escapeHtml(trimmed);
        htmlContent += `<p>${escaped.replace(/\n/g, '<br>')}</p>\n`;
      }
    }

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    @page {
      size: ${pageSize};
      margin: ${marginMap[margins]};
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.6;
      color: #333;
    }
    p { margin-bottom: 1em; }
  </style>
</head>
<body>
${htmlContent}
</body>
</html>`;

    return Buffer.from(sanitizeHtml(html), 'utf-8');
  }

  /** @deprecated 仅用于兼容旧调用；返回的是 HTML，不是 PDF 文件 */
  async toPDF(text: string, options?: ConversionOptions): Promise<Buffer> {
    return this.toPDFHtml(text, options);
  }

  async toDOCX(text: string): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun } = await import('docx');

    const paragraphs = text.split(/\n\s*\n/);

    const docParagraphs = paragraphs
      .filter(para => para.trim())
      .map(para => {
        const trimmed = para.trim();
        return new Paragraph({
          children: [
            new TextRun({
              text: trimmed,
              size: 24
            })
          ]
        });
      });

    const doc = new Document({
      sections: [{
        properties: {},
        children: docParagraphs
      }]
    });

    return await Packer.toBuffer(doc);
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  private isLikelyCodeBlock(text: string): boolean {
    const lines = text.split('\n');
    if (lines.length < 2) return false;

    const hasConsistentIndentation = lines.every(line =>
      line.startsWith('  ') || line.startsWith('\t') || line.trim() === ''
    );

    const hasCodePatterns = /[{}\[\]();=]/.test(text) &&
      (text.includes('function') || text.includes('const ') ||
        text.includes('var ') || text.includes('let ') ||
        text.includes('def ') || text.includes('class ') ||
        text.includes('import ') || text.includes('from '));

    return hasConsistentIndentation || hasCodePatterns;
  }

  private isLikelyHeading(text: string): boolean {
    if (text.length > 100) return false;

    const words = text.split(/\s+/);
    if (words.length > 10) return false;

    const hasNumberPrefix = /^\d+[\.\)]\s/.test(text);
    const isAllCaps = text === text.toUpperCase() && /[A-Z]/.test(text);

    return hasNumberPrefix || isAllCaps;
  }

  private isListItem(text: string): boolean {
    const lines = text.split('\n');
    return lines.some(line =>
      /^\s*[-*+]\s/.test(line) || /^\s*\d+\.\s/.test(line)
    );
  }
}
