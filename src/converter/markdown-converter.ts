import { ConversionOptions } from '../types';
import { readTextWithEncoding } from './text-encoding';
import { isSafeUrl, sanitizeHtml } from './html-sanitize';
import { buildPdfHtml } from './pdf-styles';

export class MarkdownConverter {
  async read(filePath: string): Promise<string> {
    return readTextWithEncoding(filePath);
  }

  async toHTML(markdown: string): Promise<Buffer> {
    const MarkdownIt = (await import('markdown-it')).default;
    const md = new MarkdownIt({
      html: true,
      linkify: true,
      typographer: true
    });
    md.validateLink = isSafeUrl;

    const htmlContent = sanitizeHtml(md.render(markdown));

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Converted Document</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; color: #333; }
    h1, h2, h3, h4, h5, h6 { margin-top: 24px; margin-bottom: 16px; font-weight: 600; line-height: 1.25; }
    h1 { font-size: 2em; border-bottom: 1px solid #eaecef; padding-bottom: 0.3em; }
    h2 { font-size: 1.5em; border-bottom: 1px solid #eaecef; padding-bottom: 0.3em; }
    h3 { font-size: 1.25em; }
    code { background: #f6f8fa; padding: 0.2em 0.4em; border-radius: 3px; font-size: 85%; }
    pre { background: #f6f8fa; padding: 16px; border-radius: 6px; overflow-x: auto; }
    pre code { background: transparent; padding: 0; }
    blockquote { border-left: 4px solid #dfe2e5; padding: 0 1em; color: #6a737d; margin: 0; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #dfe2e5; padding: 6px 13px; }
    th { background-color: #f6f8fa; }
    img { max-width: 100%; }
    a { color: #0366d6; text-decoration: none; }
    a:hover { text-decoration: underline; }
    ul, ol { padding-left: 2em; }
    li + li { margin-top: 0.25em; }
  </style>
</head>
<body>
${htmlContent}
</body>
</html>`;

    return Buffer.from(html, 'utf-8');
  }

  /** 生成带打印样式的 HTML，由 Electron 主进程渲染为真正的 PDF */
  async toPDFHtml(markdown: string, options?: ConversionOptions): Promise<Buffer> {
    const MarkdownIt = (await import('markdown-it')).default;
    const md = new MarkdownIt({ html: true, linkify: true, typographer: true });
    md.validateLink = isSafeUrl;
    return Buffer.from(buildPdfHtml(md.render(markdown), options), 'utf-8');
  }

  /** @deprecated 仅用于兼容旧调用；返回的是 HTML，不是 PDF 文件 */
  async toPDF(markdown: string, options?: ConversionOptions): Promise<Buffer> {
    return this.toPDFHtml(markdown, options);
  }

  async toDOCX(markdown: string, options?: ConversionOptions): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
    const { docxBodyParagraphStyle, docxNonBodyParagraphStyle, docxRunStyle } = await import('./docx-style');
    const style = options?.docxStyle;
    const runDefaults = docxRunStyle(style);
    const bodyPara = docxBodyParagraphStyle(style);
    const nonBodyPara = docxNonBodyParagraphStyle(style);

    const lines = markdown.split('\n');
    const paragraphs: any[] = [];
    let inCodeBlock = false;

    for (const line of lines) {
      const trimmedLine = line.trim();

      if (/^```/.test(trimmedLine)) {
        inCodeBlock = !inCodeBlock;
        continue;
      }
      if (!trimmedLine) {
        continue;
      }

      let headingLevel: typeof HeadingLevel[keyof typeof HeadingLevel] | undefined;
      let text = trimmedLine;
      let isNonBody = inCodeBlock;

      if (inCodeBlock) {
        // 代码块内所有行均不应用首行缩进
      } else if (trimmedLine.startsWith('# ')) {
        headingLevel = HeadingLevel.HEADING_1;
        text = trimmedLine.substring(2);
        isNonBody = true;
      } else if (trimmedLine.startsWith('## ')) {
        headingLevel = HeadingLevel.HEADING_2;
        text = trimmedLine.substring(3);
        isNonBody = true;
      } else if (trimmedLine.startsWith('### ')) {
        headingLevel = HeadingLevel.HEADING_3;
        text = trimmedLine.substring(4);
        isNonBody = true;
      } else if (trimmedLine.startsWith('#### ')) {
        headingLevel = HeadingLevel.HEADING_4;
        text = trimmedLine.substring(5);
        isNonBody = true;
      } else if (trimmedLine.startsWith('##### ')) {
        headingLevel = HeadingLevel.HEADING_5;
        text = trimmedLine.substring(6);
        isNonBody = true;
      } else if (trimmedLine.startsWith('###### ')) {
        headingLevel = HeadingLevel.HEADING_6;
        text = trimmedLine.substring(7);
        isNonBody = true;
      } else if (/^[-*+]\s+/.test(trimmedLine) || /^\d+\.\s+/.test(trimmedLine) || /^>\s?/.test(trimmedLine)) {
        isNonBody = true;
      }

      const textRuns = this.parseInlineFormatting(text, TextRun, runDefaults);

      const paragraph = new Paragraph({
        children: textRuns,
        heading: headingLevel,
        ...(isNonBody ? nonBodyPara : bodyPara)
      });

      paragraphs.push(paragraph);
    }

    const doc = new Document({
      sections: [{
        properties: {},
        children: paragraphs
      }]
    });

    return await Packer.toBuffer(doc);
  }

  async toText(markdown: string): Promise<Buffer> {
    let text = markdown;

    text = text.replace(/^#{1,6}\s+/gm, '');
    text = text.replace(/\*\*(.*?)\*\*/g, '$1');
    text = text.replace(/\*(.*?)\*/g, '$1');
    text = text.replace(/__(.*?)__/g, '$1');
    text = text.replace(/_(.*?)_/g, '$1');
    text = text.replace(/~~(.*?)~~/g, '$1');
    text = text.replace(/`{3}[\s\S]*?`{3}/g, (match) => {
      return match.replace(/`{3}\w*\n?/g, '').trim();
    });
    text = text.replace(/`(.*?)`/g, '$1');
    text = text.replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1');
    text = text.replace(/!\[([^\]]*)\]\([^\)]+\)/g, '');
    text = text.replace(/^[-*+]\s+/gm, '• ');
    text = text.replace(/^\d+\.\s+/gm, (match) => match);
    text = text.replace(/^>\s+/gm, '');
    text = text.replace(/---/g, '');
    text = text.replace(/\n{3,}/g, '\n\n');

    return Buffer.from(text.trim(), 'utf-8');
  }

  private parseInlineFormatting(text: string, TextRun: new (options: any) => any, runDefaults?: object): any[] {
    const runs: any[] = [];
    const defaults = runDefaults || {};

    const regex = /(\*\*(.*?)\*\*|\*(.*?)\*|`(.*?)`)/g;
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        runs.push(new TextRun({
          ...defaults,
          text: text.substring(lastIndex, match.index)
        }));
      }

      if (match[2]) {
        runs.push(new TextRun({
          ...defaults,
          text: match[2],
          bold: true
        }));
      } else if (match[3]) {
        runs.push(new TextRun({
          ...defaults,
          text: match[3],
          italics: true
        }));
      } else if (match[4]) {
        runs.push(new TextRun({
          ...defaults,
          text: match[4],
          font: 'Courier New'
        }));
      }

      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < text.length) {
      runs.push(new TextRun({
        ...defaults,
        text: text.substring(lastIndex)
      }));
    }

    if (runs.length === 0) {
      runs.push(new TextRun({ ...defaults, text }));
    }

    return runs;
  }
}
