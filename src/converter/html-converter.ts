import { ConversionOptions } from '../types';
import * as fs from 'fs';

export class HTMLConverter {
  async read(filePath: string): Promise<string> {
    return fs.readFileSync(filePath, 'utf-8');
  }

  async toMarkdown(html: string): Promise<Buffer> {
    const TurndownService = (await import('turndown')).default;

    const turndownService = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
      bulletListMarker: '-'
    });

    turndownService.addRule('strikethrough', {
      filter: ['del', 's'],
      replacement: (content) => `~~${content}~~`
    });

    turndownService.addRule('tables', {
      filter: 'table',
      replacement: (content, node) => {
        const rows = Array.from((node as HTMLElement).querySelectorAll('tr'));
        if (rows.length === 0) return '';

        let markdown = '';

        rows.forEach((row, index) => {
          const cells = Array.from(row.querySelectorAll('td, th'));
          const cellTexts = cells.map(cell => cell.textContent?.trim() || '');

          markdown += '| ' + cellTexts.join(' | ') + ' |\n';

          if (index === 0) {
            markdown += '| ' + cellTexts.map(() => '---').join(' | ') + ' |\n';
          }
        });

        return markdown;
      }
    });

    const markdown = turndownService.turndown(html);
    return Buffer.from(markdown, 'utf-8');
  }

  async toPDF(html: string, options?: ConversionOptions): Promise<Buffer> {
    const pageSize = options?.pageSize || 'A4';
    const margins = options?.margins || 'normal';

    const marginMap = {
      narrow: '0.5in',
      normal: '1in',
      wide: '1.5in'
    };

    const styledHtml = `<!DOCTYPE html>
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
    h1, h2, h3, h4, h5, h6 { color: #222; margin-top: 24px; }
    a { color: #0366d6; }
    code { background: #f6f8fa; padding: 2px 4px; border-radius: 3px; }
    pre { background: #f6f8fa; padding: 16px; border-radius: 6px; overflow-x: auto; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #ddd; padding: 8px; }
    th { background-color: #f2f2f2; }
    img { max-width: 100%; }
  </style>
</head>
<body>
${html}
</body>
</html>`;

    return Buffer.from(styledHtml, 'utf-8');
  }

  async toDOCX(html: string): Promise<Buffer> {
    const mammoth = await import('mammoth');
    const result = await mammoth.convertToHtml({
      buffer: Buffer.from(html, 'utf-8')
    });

    const { Document, Packer } = await import('docx');

    const doc = new Document({
      sections: [{
        properties: {},
        children: []
      }]
    });

    return await Packer.toBuffer(doc);
  }

  async toText(html: string): Promise<Buffer> {
    let text = html;

    text = text.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
    text = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
    text = text.replace(/<br\s*\/?>/gi, '\n');
    text = text.replace(/<\/p>/gi, '\n\n');
    text = text.replace(/<\/div>/gi, '\n');
    text = text.replace(/<\/h[1-6]>/gi, '\n\n');
    text = text.replace(/<li[^>]*>/gi, '• ');
    text = text.replace(/<\/li>/gi, '\n');
    text = text.replace(/<[^>]+>/g, '');
    text = text.replace(/&nbsp;/g, ' ');
    text = text.replace(/&amp;/g, '&');
    text = text.replace(/&lt;/g, '<');
    text = text.replace(/&gt;/g, '>');
    text = text.replace(/&quot;/g, '"');
    text = text.replace(/&#039;/g, "'");
    text = text.replace(/\n{3,}/g, '\n\n');
    text = text.trim();

    return Buffer.from(text, 'utf-8');
  }
}
