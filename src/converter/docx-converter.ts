import { ConversionOptions } from '../types';
import * as fs from 'fs';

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

  async toMarkdown(text: string): Promise<Buffer> {
    const TurndownService = (await import('turndown')).default;

    const mammoth = await import('mammoth');
    const htmlResult = await mammoth.convertToHtml({
      buffer: Buffer.from(text, 'utf-8')
    });

    const turndownService = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced'
    });

    turndownService.addRule('strikethrough', {
      filter: ['del', 's'],
      replacement: (content) => `~~${content}~~`
    });

    const markdown = turndownService.turndown(htmlResult.value);
    return Buffer.from(markdown, 'utf-8');
  }

  async toHTML(text: string): Promise<Buffer> {
    const mammoth = await import('mammoth');
    const result = await mammoth.convertToHtml({
      buffer: Buffer.from(text, 'utf-8')
    });

    const html = `<!DOCTYPE html>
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
${result.value}
</body>
</html>`;

    return Buffer.from(html, 'utf-8');
  }

  async toPDF(text: string, options?: ConversionOptions): Promise<Buffer> {
    const mammoth = await import('mammoth');
    const htmlResult = await mammoth.convertToHtml({
      buffer: Buffer.from(text, 'utf-8')
    });

    const pageSize = options?.pageSize || 'A4';
    const margins = options?.margins || 'normal';

    const marginMap = {
      narrow: '0.5in',
      normal: '1in',
      wide: '1.5in'
    };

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
      font-family: Arial, sans-serif;
      line-height: 1.6;
    }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #ddd; padding: 8px; }
    th { background-color: #f2f2f2; }
  </style>
</head>
<body>
${htmlResult.value}
</body>
</html>`;

    return Buffer.from(html, 'utf-8');
  }

  async toText(text: string): Promise<Buffer> {
    return Buffer.from(text, 'utf-8');
  }
}
