import { ConversionOptions } from '../types';
import { readTextWithEncoding } from './text-encoding';
import { sanitizeHtml } from './html-sanitize';

export class HTMLConverter {
  async read(filePath: string): Promise<string> {
    return readTextWithEncoding(filePath);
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

  /** 生成带打印样式的 HTML，由 Electron 主进程渲染为真正的 PDF */
  async toPDFHtml(html: string, options?: ConversionOptions): Promise<Buffer> {
    const pageSize = options?.pageSize || 'A4';
    const margins = options?.margins || 'normal';

    const marginMap = {
      narrow: '0.5in',
      normal: '1in',
      wide: '1.5in'
    };

    // 如果输入已经是完整 HTML 文档，直接使用；否则包裹一层
    const hasHtmlTag = /<html[\s>]/i.test(html);
    const bodyContent = sanitizeHtml(hasHtmlTag
      ? html.replace(/<\/?(!doctype|html|head|body)[^>]*>/gi, '')
      : html);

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
${bodyContent}
</body>
</html>`;

    return Buffer.from(styledHtml, 'utf-8');
  }

  /** @deprecated 仅用于兼容旧调用；返回的是 HTML，不是 PDF 文件 */
  async toPDF(html: string, options?: ConversionOptions): Promise<Buffer> {
    return this.toPDFHtml(html, options);
  }

  async toDOCX(html: string): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');

    // 从 HTML 中提取文本内容，保留基本结构
    const children: any[] = [];

    // 提取 body 内容（如果有）
    let bodyContent = html;
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyMatch) {
      bodyContent = bodyMatch[1];
    }

    // 移除 style 和 script 标签
    bodyContent = bodyContent.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
    bodyContent = bodyContent.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');

    // 按块级元素分割
    const blocks = bodyContent.split(/(?=<(?:h[1-6]|p|div|li|blockquote|pre)[\s>])/i);

    for (const block of blocks) {
      const trimmed = block.trim();
      if (!trimmed) continue;

      // 标题
      const headingMatch = trimmed.match(/^<h([1-6])[^>]*>([\s\S]*?)<\/h[1-6]>/i);
      if (headingMatch) {
        const level = parseInt(headingMatch[1]);
        const text = this.stripTags(headingMatch[2]).trim();
        if (!text) continue;
        const headingLevels = [
          HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
          HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6
        ];
        children.push(new Paragraph({
          heading: headingLevels[level - 1],
          children: [new TextRun({ text })]
        }));
        continue;
      }

      // 列表项
      const liMatch = trimmed.match(/^<li[^>]*>([\s\S]*?)<\/li>/i);
      if (liMatch) {
        const text = this.stripTags(liMatch[1]).trim();
        if (text) {
          children.push(new Paragraph({
            children: [new TextRun({ text: `• ${text}` })]
          }));
        }
        continue;
      }

      // 代码块
      const preMatch = trimmed.match(/^<pre[^>]*>([\s\S]*?)<\/pre>/i);
      if (preMatch) {
        const text = this.stripTags(preMatch[1]).trim();
        if (text) {
          children.push(new Paragraph({
            children: [new TextRun({ text, font: 'Courier New', size: 20 })]
          }));
        }
        continue;
      }

      // 段落 / div
      const pMatch = trimmed.match(/^<(?:p|div)[^>]*>([\s\S]*?)<\/(?:p|div)>/i);
      if (pMatch) {
        const runs = this.parseInlineRuns(pMatch[1], TextRun);
        if (runs.length > 0) {
          children.push(new Paragraph({ children: runs }));
        }
        continue;
      }

      // 其他内容（纯文本行）
      const text = this.stripTags(trimmed).trim();
      if (text) {
        children.push(new Paragraph({ children: [new TextRun({ text })] }));
      }
    }

    if (children.length === 0) {
      // 兜底：至少提取纯文本
      const text = this.stripTags(html).trim();
      if (text) {
        for (const line of text.split('\n')) {
          const t = line.trim();
          if (t) {
            children.push(new Paragraph({ children: [new TextRun({ text: t })] }));
          }
        }
      }
    }

    const doc = new Document({ sections: [{ children }] });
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

  private stripTags(html: string): string {
    return html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'");
  }

  private parseInlineRuns(html: string, TextRun: new (options: any) => any): any[] {
    const runs: any[] = [];

    // 简单的内联解析：bold, italic, code
    const parts = html.split(/(<(?:strong|b|em|i|code)[^>]*>[\s\S]*?<\/(?:strong|b|em|i|code)>)/gi);

    for (const part of parts) {
      if (!part.trim()) continue;

      const boldMatch = part.match(/^<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/i);
      if (boldMatch) {
        const text = this.stripTags(boldMatch[1]).trim();
        if (text) runs.push(new TextRun({ text, bold: true }));
        continue;
      }

      const italicMatch = part.match(/^<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/i);
      if (italicMatch) {
        const text = this.stripTags(italicMatch[1]).trim();
        if (text) runs.push(new TextRun({ text, italics: true }));
        continue;
      }

      const codeMatch = part.match(/^<code[^>]*>([\s\S]*?)<\/code>/i);
      if (codeMatch) {
        const text = this.stripTags(codeMatch[1]).trim();
        if (text) runs.push(new TextRun({ text, font: 'Courier New' }));
        continue;
      }

      // 普通文本
      const text = this.stripTags(part).trim();
      if (text) runs.push(new TextRun({ text }));
    }

    return runs;
  }
}
