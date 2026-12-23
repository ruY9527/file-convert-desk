import { ConversionOptions } from '../types';
import { readTextWithEncoding } from './text-encoding';
import { sanitizeHtml } from './html-sanitize';
import { buildPdfHtml } from './pdf-styles';
import { buildTableRow } from './markdown-table';

export class HTMLConverter {
  async read(filePath: string): Promise<string> {
    return readTextWithEncoding(filePath);
  }

  async toMarkdown(html: string): Promise<Buffer> {
    // turndown 会保留 script 文本与 javascript: 链接，必须先做安全清洗
    const safeHtml = sanitizeHtml(html);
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
          const cellTexts = cells.map(cell => cell.textContent || '');

          markdown += buildTableRow(cellTexts) + '\n';

          if (index === 0) {
            markdown += '| ' + cellTexts.map(() => '---').join(' | ') + ' |\n';
          }
        });

        return markdown;
      }
    });

    const markdown = turndownService.turndown(safeHtml);
    return Buffer.from(markdown, 'utf-8');
  }

  /** 生成带打印样式的 HTML，由 Electron 主进程渲染为真正的 PDF */
  async toPDFHtml(html: string, options?: ConversionOptions): Promise<Buffer> {
    // 完整文档只取正文；移除自带 style 以确保内置主题生效
    const safeHtml = sanitizeHtml(html);
    const hasHtmlTag = /<html[\s>]/i.test(safeHtml);
    let bodyContent = hasHtmlTag
      ? safeHtml.replace(/<\/?(!doctype|html|head|body)[^>]*>/gi, '')
      : safeHtml;
    bodyContent = bodyContent.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
    return Buffer.from(buildPdfHtml(bodyContent, options), 'utf-8');
  }

  /** @deprecated 仅用于兼容旧调用；返回的是 HTML，不是 PDF 文件 */
  async toPDF(html: string, options?: ConversionOptions): Promise<Buffer> {
    return this.toPDFHtml(html, options);
  }

  async toDOCX(html: string, options?: ConversionOptions): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
    const { docxBodyParagraphStyle, docxNonBodyParagraphStyle, docxRunStyle } = await import('./docx-style');
    const style = options?.docxStyle;
    const runDefaults = docxRunStyle(style);
    const bodyPara = docxBodyParagraphStyle(style);
    const nonBodyPara = docxNonBodyParagraphStyle(style);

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
          ...nonBodyPara,
          children: [new TextRun({ ...runDefaults, text })]
        }));
        continue;
      }

      // 列表项
      const liMatch = trimmed.match(/^<li[^>]*>([\s\S]*?)<\/li>/i);
      if (liMatch) {
        const text = this.stripTags(liMatch[1]).trim();
        if (text) {
          children.push(new Paragraph({
            ...nonBodyPara,
            children: [new TextRun({ ...runDefaults, text: `• ${text}` })]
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
            ...nonBodyPara,
            children: [new TextRun({ text, font: 'Courier New', size: 20 })]
          }));
        }
        continue;
      }

      // 段落 / div
      const pMatch = trimmed.match(/^<(?:p|div)[^>]*>([\s\S]*?)<\/(?:p|div)>/i);
      if (pMatch) {
        const runs = this.parseInlineRuns(pMatch[1], TextRun, runDefaults);
        if (runs.length > 0) {
          children.push(new Paragraph({ ...bodyPara, children: runs }));
        }
        continue;
      }

      // 其他内容（纯文本行）
      const text = this.stripTags(trimmed).trim();
      if (text) {
        children.push(new Paragraph({ ...bodyPara, children: [new TextRun({ ...runDefaults, text })] }));
      }
    }

    if (children.length === 0) {
      // 兜底：至少提取纯文本
      const text = this.stripTags(html).trim();
      if (text) {
        for (const line of text.split('\n')) {
          const t = line.trim();
          if (t) {
            children.push(new Paragraph({ ...bodyPara, children: [new TextRun({ ...runDefaults, text: t })] }));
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

  private parseInlineRuns(html: string, TextRun: new (options: any) => any, runDefaults?: object): any[] {
    const runs: any[] = [];
    const defaults = runDefaults || {};

    // 简单的内联解析：bold, italic, code
    const parts = html.split(/(<(?:strong|b|em|i|code)[^>]*>[\s\S]*?<\/(?:strong|b|em|i|code)>)/gi);

    for (const part of parts) {
      if (!part.trim()) continue;

      const boldMatch = part.match(/^<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/i);
      if (boldMatch) {
        const text = this.stripTags(boldMatch[1]).trim();
        if (text) runs.push(new TextRun({ ...defaults, text, bold: true }));
        continue;
      }

      const italicMatch = part.match(/^<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/i);
      if (italicMatch) {
        const text = this.stripTags(italicMatch[1]).trim();
        if (text) runs.push(new TextRun({ ...defaults, text, italics: true }));
        continue;
      }

      const codeMatch = part.match(/^<code[^>]*>([\s\S]*?)<\/code>/i);
      if (codeMatch) {
        const text = this.stripTags(codeMatch[1]).trim();
        if (text) runs.push(new TextRun({ ...defaults, text, font: 'Courier New' }));
        continue;
      }

      // 普通文本
      const text = this.stripTags(part).trim();
      if (text) runs.push(new TextRun({ ...defaults, text }));
    }

    return runs;
  }
}
