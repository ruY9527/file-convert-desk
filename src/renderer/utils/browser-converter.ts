import MarkdownIt from 'markdown-it';
import TurndownService from 'turndown';
import { FileFormat } from '../../types';
import { isSafeUrl, sanitizeHtml } from '../../converter/html-sanitize';
import { translate } from '../../i18n';
import type { Locale } from '../../types';
import { buildTableRow } from '../../converter/markdown-table';
import { getFileFormat } from './file';

/** Vite base: './' + Electron file:// 协议下必须使用相对路径 */
const PDF_WORKER_SRC = './pdf.worker.min.js';

const markdownIt = new MarkdownIt({ html: false, linkify: true, typographer: true });
markdownIt.validateLink = isSafeUrl;

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-'
});
turndown.addRule('strikethrough', {
  filter: ['del', 's'],
  replacement: (content: string) => `~~${content}~~`
});
turndown.addRule('tables', {
  filter: 'table',
  replacement: (_content: string, node: Node) => {
    const rows = Array.from((node as HTMLElement).querySelectorAll('tr'));
    if (rows.length === 0) return '';
    const lines = rows.map((row, index) => {
      const cells = Array.from(row.querySelectorAll('td, th')).map(cell => cell.textContent || '');
      const line = buildTableRow(cells);
      return index === 0 ? `${line}\n| ${cells.map(() => '---').join(' | ')} |` : line;
    });
    return `${lines.join('\n')}\n\n`;
  }
});

export interface BrowserConversionResult {
  blob: Blob;
  extension: string;
  notice?: string;
}

const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/** 从已加载的 PDF 文档中提取文本，保留换行与段落结构 */
const extractTextFromPdfDoc = async (pdfDoc: any): Promise<string> => {
  let fullText = '';
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const textContent = await page.getTextContent();
    let pageText = '';
    let lastY: number | null = null;

    for (const item of textContent.items as any[]) {
      if (!item || typeof item.str !== 'string') continue;
      const y = Array.isArray(item.transform) ? item.transform[5] : undefined;
      const changedLine = typeof y === 'number' && lastY !== null && Math.abs(lastY - y) > 3;
      if (pageText && (changedLine || item.hasEOL)) pageText += '\n';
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
};

/** 复用同一次 getDocument 结果渲染扫描件页面 */
const renderPDFPages = async (pdfDoc: any): Promise<{ images: Blob[], widths: number[], heights: number[] }> => {
  const images: Blob[] = [];
  const widths: number[] = [];
  const heights: number[] = [];

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;

    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((b) => resolve(b!), 'image/png');
    });

    images.push(blob);
    widths.push(viewport.width);
    heights.push(viewport.height);
  }
  return { images, widths, heights };
};

const isTextGarbled = (text: string): boolean => {
  if (!text || !text.trim()) return true;
  const cleaned = text.replace(/\s+/g, '');
  if (!cleaned) return true;

  let garbledCount = 0;
  for (const char of cleaned) {
    const code = char.charCodeAt(0);
    if ((code >= 0xE000 && code <= 0xF8FF) || code === 0xFFFD || (code < 0x20 && code !== 0x0A && code !== 0x0D && code !== 0x09)) {
      garbledCount += 1;
    }
  }
  return garbledCount / cleaned.length > 0.3;
};

const htmlToText = (html: string): string => html
  .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
  .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/p>/gi, '\n\n')
  .replace(/<\/div>/gi, '\n')
  .replace(/<\/h[1-6]>/gi, '\n\n')
  .replace(/<li[^>]*>/gi, '• ')
  .replace(/<\/li>/gi, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#039;/g, "'")
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const markdownToText = (markdown: string): string => markdown
  .replace(/^```[^\n]*$/gm, '')
  .replace(/^#{1,6}\s+/gm, '')
  .replace(/\*\*(.*?)\*\*/g, '$1')
  .replace(/\*(.*?)\*/g, '$1')
  .replace(/__(.*?)__/g, '$1')
  .replace(/_(.*?)_/g, '$1')
  .replace(/~~(.*?)~~/g, '$1')
  .replace(/`(.*?)`/g, '$1')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^[-*+]\s+/gm, '• ')
  .replace(/^>\s+/gm, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const textToMarkdown = (text: string): string => text
  .split(/\n\s*\n/)
  .map(paragraph => {
    const trimmed = paragraph.trim();
    if (!trimmed) return '';
    if (trimmed.length < 50 && trimmed === trimmed.toUpperCase() && /[A-Z一-龥]/.test(trimmed)) {
      return `## ${trimmed}`;
    }
    return trimmed;
  })
  .join('\n\n');

const buildHtmlDocument = (body: string, printStyles = false): string => {
  const pageStyle = printStyles ? '@page { size: A4; margin: 2cm; }' : '';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    ${pageStyle}
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; }
    h1, h2, h3, h4, h5, h6 { color: #333; margin-top: 24px; }
    code { background: #f4f4f4; padding: 2px 6px; border-radius: 3px; }
    pre { background: #f4f4f4; padding: 16px; border-radius: 6px; overflow-x: auto; }
    pre code { background: transparent; padding: 0; }
    a { color: #0366d6; }
    ul { padding-left: 2em; }
    blockquote { border-left: 4px solid #dfe2e5; padding: 0 1em; color: #6a737d; }
    img { max-width: 100%; height: auto; }
  </style>
</head>
<body>
${body}
</body>
</html>`;
};

const blobFromDataUrl = (blob: Blob): Promise<string> => new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.readAsDataURL(blob);
});

const parseInlineFormatting = (text: string, TextRun: new (options: any) => any): any[] => {
  const runs: any[] = [];
  const regex = /(\*\*(.*?)\*\*|\*(.*?)\*|`(.*?)`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) runs.push(new TextRun({ text: text.substring(lastIndex, match.index) }));
    if (match[2]) runs.push(new TextRun({ text: match[2], bold: true }));
    else if (match[3]) runs.push(new TextRun({ text: match[3], italics: true }));
    else if (match[4]) runs.push(new TextRun({ text: match[4], font: 'Courier New' }));
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) runs.push(new TextRun({ text: text.substring(lastIndex) }));
  if (runs.length === 0) runs.push(new TextRun({ text }));
  return runs;
};

/**
 * 浏览器端转换。PDF 目标只生成打印用 HTML（扩展名 .html），
 * 再由用户通过浏览器打印另存为 PDF，绝不把 HTML 伪装成 .pdf 下载。
 */
export async function convertFileInBrowser(file: File, targetFormat: FileFormat, locale: Locale = 'zh-CN'): Promise<BrowserConversionResult> {
  const sourceFormat = getFileFormat(file.name);
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate(locale, key, params);

  let text = '';
  let scannedPDFImages: { images: Blob[], widths: number[], heights: number[] } | null = null;

  if (sourceFormat === 'pdf') {
    try {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
      const pdfDoc = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      try {
        text = await extractTextFromPdfDoc(pdfDoc);
        if (isTextGarbled(text)) scannedPDFImages = await renderPDFPages(pdfDoc);
      } finally {
        await pdfDoc.destroy();
      }
    } catch (error) {
      console.error('PDF 解析失败:', error);
      throw new Error('PDF 文件解析失败，请确保文件未损坏');
    }
  } else if (sourceFormat === 'docx') {
    try {
      const mammoth = await import('mammoth');
      text = (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
    } catch (error) {
      console.error('DOCX 解析失败:', error);
      throw new Error('Word 文档解析失败，请确保文件未损坏');
    }
  } else {
    text = await file.text();
  }

  if (targetFormat === 'txt') {
    const content = scannedPDFImages
      ? `[扫描件PDF，共 ${scannedPDFImages.images.length} 页，无法提取文本内容]`
      : sourceFormat === 'html' ? htmlToText(text) : markdownToText(text);
    return { blob: new Blob([content], { type: 'text/plain;charset=utf-8' }), extension: 'txt' };
  }

  if (targetFormat === 'md') {
    let content: string;
    if (scannedPDFImages) {
      const lines: string[] = [];
      for (let i = 0; i < scannedPDFImages.images.length; i += 1) {
        lines.push(`![第 ${i + 1} 页](${await blobFromDataUrl(scannedPDFImages.images[i])})`);
      }
      content = lines.join('\n\n');
    } else if (sourceFormat === 'html') {
      content = turndown.turndown(text);
    } else if (sourceFormat === 'txt') {
      content = textToMarkdown(text);
    } else {
      content = text;
    }
    return { blob: new Blob([content], { type: 'text/markdown;charset=utf-8' }), extension: 'md' };
  }

  if (targetFormat === 'html' || targetFormat === 'pdf') {
    let body: string;
    if (scannedPDFImages) {
      const tags: string[] = [];
      for (let i = 0; i < scannedPDFImages.images.length; i += 1) {
        tags.push(`<div style="margin-bottom:20px;page-break-after:always;"><img src="${await blobFromDataUrl(scannedPDFImages.images[i])}" alt="第 ${i + 1} 页" /></div>`);
      }
      body = tags.join('\n');
    } else if (sourceFormat === 'md') {
      body = markdownIt.render(text);
    } else if (sourceFormat === 'html') {
      const bodyMatch = text.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      body = bodyMatch ? bodyMatch[1] : text;
    } else {
      body = text.split(/\n\s*\n/).map(paragraph => `<p>${escapeHtml(paragraph.trim()).replace(/\n/g, '<br>')}</p>`).join('\n');
    }

    const html = sanitizeHtml(buildHtmlDocument(body, targetFormat === 'pdf'));
    if (targetFormat === 'pdf') {
      return {
        blob: new Blob([html], { type: 'text/html;charset=utf-8' }),
        extension: 'html',
        notice: t('errPdfExport')
      };
    }
    return { blob: new Blob([html], { type: 'text/html;charset=utf-8' }), extension: 'html' };
  }

  // DOCX
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, PageBreak } = await import('docx');
  const children: any[] = [];

  if (scannedPDFImages) {
    const { images, widths, heights } = scannedPDFImages;
    for (let i = 0; i < images.length; i += 1) {
      const imgData = await images[i].arrayBuffer();
      const displayWidth = Math.min(602, widths[i]);
      const displayHeight = widths[i] > 0 ? Math.round(heights[i] * (displayWidth / widths[i])) : Math.round(heights[i]);
      children.push(new Paragraph({
        children: [new ImageRun({
          data: new Uint8Array(imgData),
          transformation: { width: displayWidth, height: displayHeight }
        })]
      }));
      if (i < images.length - 1) children.push(new Paragraph({ children: [new PageBreak()] }));
    }
  } else {
    const headingLevels: Record<number, typeof HeadingLevel[keyof typeof HeadingLevel]> = {
      1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3,
      4: HeadingLevel.HEADING_4, 5: HeadingLevel.HEADING_5, 6: HeadingLevel.HEADING_6
    };

    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) {
        children.push(new Paragraph({ children: [] }));
        continue;
      }
      if (sourceFormat === 'md') {
        const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
        if (heading) {
          children.push(new Paragraph({
            heading: headingLevels[heading[1].length],
            children: parseInlineFormatting(heading[2], TextRun)
          }));
        } else if (/^[-*+]\s+/.test(trimmed)) {
          children.push(new Paragraph({
            children: [new TextRun({ text: '• ' }), ...parseInlineFormatting(trimmed.replace(/^[-*+]\s+/, ''), TextRun)]
          }));
        } else {
          children.push(new Paragraph({ children: parseInlineFormatting(trimmed, TextRun) }));
        }
      } else {
        children.push(new Paragraph({ children: [new TextRun({ text: htmlToText(trimmed) })] }));
      }
    }
  }

  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  return {
    blob,
    extension: 'docx',
    notice: undefined
  };
}
