import { ConversionOptions } from '../types';
import * as fs from 'fs';
import { sanitizeHtml } from './html-sanitize';

export class DOCXConverter {
  async read(filePath: string): Promise<string> {
    const mammoth = await import('mammoth');
    const buffer = fs.readFileSync(filePath);

    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  async readAsHTML(filePath: string): Promise<string> {
    const mammoth = await import('mammoth');
    const buffer = fs.readFileSync(filePath);

    const result = await mammoth.convertToHtml({ buffer });
    return result.value;
  }

  async toMarkdown(html: string): Promise<Buffer> {
    const TurndownService = (await import('turndown')).default;

    const turndownService = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced'
    });

    turndownService.addRule('strikethrough', {
      filter: ['del', 's'],
      replacement: (content) => `~~${content}~~`
    });

    const markdown = turndownService.turndown(html);
    return Buffer.from(markdown, 'utf-8');
  }

  async toHTML(html: string): Promise<Buffer> {
    const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Converted Document</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; }
    h1, h2, h3 { color: #333; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
    th { background-color: #f2f2f2; }
  </style>
</head>
<body>
${html}
</body>
</html>`;

    return Buffer.from(fullHtml, 'utf-8');
  }

  /** 生成带打印样式的 HTML，由 Electron 主进程渲染为真正的 PDF */
  async toPDFHtml(html: string, options?: ConversionOptions): Promise<Buffer> {
    html = sanitizeHtml(html);
    const pageSize = options?.pageSize || 'A4';
    const margins = options?.margins || 'normal';

    const marginMap = {
      narrow: '0.5in',
      normal: '1in',
      wide: '1.5in'
    };

    const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    @page {
      size: ${pageSize};
      margin: ${marginMap[margins]};
    }
    body {
      font-family: Arial, sans-serif;
      line-height: 1.6;
    }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #ddd; padding: 8px; }
    th { background-color: #f2f2f2; }
  </style>
</head>
<body>
${html}
</body>
</html>`;

    return Buffer.from(fullHtml, 'utf-8');
  }

  /** @deprecated 仅用于兼容旧调用；返回的是 HTML，不是 PDF 文件 */
  async toPDF(html: string, options?: ConversionOptions): Promise<Buffer> {
    return this.toPDFHtml(html, options);
  }

  async toText(text: string): Promise<Buffer> {
    return Buffer.from(text, 'utf-8');
  }
}
