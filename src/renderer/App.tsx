import React, { useState, useCallback } from 'react';
import FileDropZone from './components/FileDropZone';
import FileList from './components/FileList';
import ConversionSettings from './components/ConversionSettings';
import ConversionProgress from './components/ConversionProgress';
import ConversionResult from './components/ConversionResult';
import BatchResultList from './components/BatchResultList';
import Header from './components/Header';
import { FileFormat, FileInfo, ConversionOptions, ConversionProgress as Progress } from '../types';
import { BatchResultItem } from './components/BatchResultList';

type AppState = 'idle' | 'files-selected' | 'converting' | 'completed' | 'batch-completed' | 'error';

const getFileFormat = (filename: string): FileFormat => {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const formatMap: Record<string, FileFormat> = {
    pdf: 'pdf', doc: 'docx', docx: 'docx', md: 'md', markdown: 'md',
    html: 'html', htm: 'html', txt: 'txt'
  };
  return formatMap[ext] || 'txt';
};

// 判断 PDF 是否为扫描件（无文本层）
const isScannedPDF = async (pdfDoc: any): Promise<boolean> => {
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const textContent = await page.getTextContent();
    if (textContent.items.length > 0) return false;
  }
  return true;
};

// 将 PDF 每页渲染为图片
const renderPDFPagesToImages = async (file: File): Promise<{ images: Blob[], widths: number[], heights: number[] }> => {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.js`;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  const images: Blob[] = [];
  const widths: number[] = [];
  const heights: number[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2 });

    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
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

// 使用 pdf.js 解析 PDF 文件（提取文本）
const parsePDFText = async (file: File): Promise<string> => {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.js`;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  let fullText = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item: any) => item.str)
      .join(' ');
    if (i > 1) fullText += '\n\n';
    fullText += pageText;
  }
  return fullText;
};

// 检测文本是否为乱码（字体编码问题导致的不可读内容）
const isTextGarbled = (text: string): boolean => {
  if (!text || text.trim().length === 0) return true;

  // 替换空白后统计有效字符
  const cleaned = text.replace(/\s+/g, '');
  if (cleaned.length === 0) return true;

  // 统计乱码特征字符：PUA 区域、替换字符、连续不可识别符号
  let garbledCount = 0;
  for (const char of cleaned) {
    const code = char.charCodeAt(0);
    // PUA (Private Use Area) 区域：0xE000-0xF8FF，常见于 PDF 字体自定义编码
    // 替换字符 U+FFFD
    // 控制字符（除了常见的换行/tab）
    if ((code >= 0xE000 && code <= 0xF8FF) || code === 0xFFFD || (code < 0x20 && code !== 0x0A && code !== 0x0D && code !== 0x09)) {
      garbledCount++;
    }
  }

  // 如果超过 30% 的字符是乱码特征，认为是乱码
  return garbledCount / cleaned.length > 0.3;
};

// 使用 mammoth.js 解析 DOCX 文件
const parseDOCX = async (file: File): Promise<string> => {
  // 动态加载 mammoth.js
  const mammoth = await import('mammoth');

  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });

  return result.value;
};

// Markdown 内联语法转 HTML（bold, italic, code, links）
const inlineMdToHtml = (text: string): string => {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\(([^\)]+)\)/g, '<a href="$2">$1</a>');
};

// Markdown 内联语法转 DOCX TextRun 数组（bold, italic, code）
const parseInlineFormatting = async (text: string): Promise<any[]> => {
  const { TextRun } = await import('docx');
  const runs: any[] = [];
  const regex = /(\*\*(.*?)\*\*|\*(.*?)\*|`(.*?)`)/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      runs.push(new TextRun({ text: text.substring(lastIndex, match.index) }));
    }
    if (match[2]) {
      runs.push(new TextRun({ text: match[2], bold: true }));
    } else if (match[3]) {
      runs.push(new TextRun({ text: match[3], italics: true }));
    } else if (match[4]) {
      runs.push(new TextRun({ text: match[4], font: 'Courier New' }));
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    runs.push(new TextRun({ text: text.substring(lastIndex) }));
  }
  if (runs.length === 0) {
    runs.push(new TextRun({ text }));
  }
  return runs;
};

// 简单的浏览器端转换函数
const convertFileInBrowser = async (file: File, targetFormat: FileFormat): Promise<Blob> => {
  const sourceFormat = file.name.split('.').pop()?.toLowerCase() || 'txt';

  let text: string;

  // 检测 PDF 是否为扫描件
  let scannedPDFImages: { images: Blob[], widths: number[], heights: number[] } | null = null;
  if (sourceFormat === 'pdf') {
    try {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.js`;
      const ab = await file.arrayBuffer();
      const pdfDoc = await pdfjsLib.getDocument({ data: ab }).promise;
      const scanned = await isScannedPDF(pdfDoc);
      if (scanned) {
        scannedPDFImages = await renderPDFPagesToImages(file);
      }
    } catch (e) {
      console.error('PDF 检测失败:', e);
    }
  }

  // PDF 和 DOCX 文件需要特殊处理
  if (sourceFormat === 'pdf' && !scannedPDFImages) {
    try {
      text = await parsePDFText(file);
      // 检测提取的文本是否为乱码（字体编码问题）
      if (isTextGarbled(text)) {
        console.log('PDF 文本提取结果为乱码，回退为图片模式');
        scannedPDFImages = await renderPDFPagesToImages(file);
      }
    } catch (error) {
      console.error('PDF 解析失败:', error);
      throw new Error('PDF 文件解析失败，请确保文件未损坏');
    }
  } else if (sourceFormat === 'docx' || sourceFormat === 'doc') {
    try {
      text = await parseDOCX(file);
    } catch (error) {
      console.error('DOCX 解析失败:', error);
      throw new Error('Word 文档解析失败，请确保文件未损坏');
    }
  } else {
    text = await file.text();
  }

  let outputContent: string;
  let mimeType: string;

  switch (targetFormat) {
    case 'txt':
      if (scannedPDFImages) {
        outputContent = `[扫描件PDF，共 ${scannedPDFImages.images.length} 页，无法提取文本内容]`;
      } else if (sourceFormat === 'html' || sourceFormat === 'htm') {
        // HTML→TXT：移除标签并解码 HTML 实体
        outputContent = text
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
      } else {
        outputContent = text
        .replace(/#{1,6}\s+/g, '')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\*(.*?)\*/g, '$1')
        .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
        .replace(/<[^>]+>/g, '')
        .replace(/```[\s\S]*?```/g, (match) => match.replace(/```\w*\n?/g, '').trim());
      }
      mimeType = 'text/plain';
      break;

    case 'md':
      if (scannedPDFImages) {
        // 扫描件 PDF：将每页渲染为图片嵌入 Markdown
        const mdImageLines: string[] = [];
        for (let i = 0; i < scannedPDFImages.images.length; i++) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(scannedPDFImages!.images[i]);
          });
          mdImageLines.push(`![第 ${i + 1} 页](${dataUrl})\n`);
        }
        outputContent = mdImageLines.join('\n');
      } else if (sourceFormat === 'html' || sourceFormat === 'htm') {
        outputContent = text
          .replace(/<h1[^>]*>(.*?)<\/h1>/gi, '# $1\n\n')
          .replace(/<h2[^>]*>(.*?)<\/h2>/gi, '## $1\n\n')
          .replace(/<h3[^>]*>(.*?)<\/h3>/gi, '### $1\n\n')
          .replace(/<h4[^>]*>(.*?)<\/h4>/gi, '#### $1\n\n')
          .replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n')
          .replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**')
          .replace(/<b[^>]*>(.*?)<\/b>/gi, '**$1**')
          .replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*')
          .replace(/<i[^>]*>(.*?)<\/i>/gi, '*$1*')
          .replace(/<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)')
          .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      } else if (sourceFormat === 'txt') {
        const lines = text.split('\n');
        outputContent = lines.map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return '';
          if (trimmed.length < 50 && trimmed === trimmed.toUpperCase() && /[A-Z一-龥]/.test(trimmed)) {
            return `## ${trimmed}\n`;
          }
          return trimmed;
        }).join('\n');
      } else {
        outputContent = text;
      }
      mimeType = 'text/markdown';
      break;

    case 'html':
      if (scannedPDFImages) {
        // 扫描件 PDF：将每页渲染为图片嵌入 HTML
        const imageTags: string[] = [];
        for (let i = 0; i < scannedPDFImages.images.length; i++) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(scannedPDFImages!.images[i]);
          });
          imageTags.push(`<div style="margin-bottom: 20px;"><img src="${dataUrl}" style="max-width: 100%; height: auto;" alt="第 ${i + 1} 页" /></div>`);
        }
        outputContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; }
    img { box-shadow: 0 2px 8px rgba(0,0,0,0.1); border-radius: 4px; }
  </style>
</head>
<body>
${imageTags.join('\n')}
</body>
</html>`;
      } else if (sourceFormat === 'md') {
        // MD→HTML：逐行解析 markdown，生成结构化 HTML
        const mdLines = text.split('\n');
        let mdHtml = '';
        let inList = false;
        let inCodeBlock = false;

        for (const line of mdLines) {
          // 代码块
          if (line.trim().startsWith('```')) {
            if (inCodeBlock) {
              mdHtml += '</code></pre>\n';
              inCodeBlock = false;
            } else {
              if (inList) { mdHtml += '</ul>\n'; inList = false; }
              mdHtml += '<pre><code>';
              inCodeBlock = true;
            }
            continue;
          }
          if (inCodeBlock) {
            mdHtml += line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '\n';
            continue;
          }

          const trimmed = line.trim();
          if (!trimmed) {
            if (inList) { mdHtml += '</ul>\n'; inList = false; }
            continue;
          }

          // 标题（从长到短匹配）
          const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
          if (headingMatch) {
            if (inList) { mdHtml += '</ul>\n'; inList = false; }
            const level = headingMatch[1].length;
            const content = inlineMdToHtml(headingMatch[2]);
            mdHtml += `<h${level}>${content}</h${level}>\n`;
            continue;
          }

          // 列表项
          if (/^[-*+]\s+/.test(trimmed)) {
            if (!inList) { mdHtml += '<ul>\n'; inList = true; }
            mdHtml += `<li>${inlineMdToHtml(trimmed.replace(/^[-*+]\s+/, ''))}</li>\n`;
            continue;
          }

          // 普通段落
          if (inList) { mdHtml += '</ul>\n'; inList = false; }
          mdHtml += `<p>${inlineMdToHtml(trimmed)}</p>\n`;
        }
        if (inList) mdHtml += '</ul>\n';
        if (inCodeBlock) mdHtml += '</code></pre>\n';

        outputContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; }
    h1, h2, h3, h4, h5, h6 { color: #333; margin-top: 24px; }
    code { background: #f4f4f4; padding: 2px 6px; border-radius: 3px; }
    pre { background: #f4f4f4; padding: 16px; border-radius: 6px; overflow-x: auto; }
    pre code { background: transparent; padding: 0; }
    a { color: #0366d6; }
    ul { padding-left: 2em; }
    blockquote { border-left: 4px solid #dfe2e5; padding: 0 1em; color: #6a737d; }
  </style>
</head>
<body>
${mdHtml}
</body>
</html>`;
      } else if (sourceFormat === 'txt') {
        // TXT→HTML：转义 HTML 实体，避免特殊字符破坏结构
        const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        outputContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; }
    p { margin-bottom: 1em; }
  </style>
</head>
<body>
${text.split(/\n\s*\n/).map(p => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br>')}</p>`).join('\n')}
</body>
</html>`;
      } else {
        outputContent = text;
      }
      mimeType = 'text/html';
      break;

    case 'pdf':
      if (scannedPDFImages) {
        // 扫描件 PDF：将每页渲染为图片嵌入 HTML
        const pdfImageTags: string[] = [];
        for (let i = 0; i < scannedPDFImages.images.length; i++) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(scannedPDFImages!.images[i]);
          });
          pdfImageTags.push(`<div style="margin-bottom: 20px; page-break-after: always;"><img src="${dataUrl}" style="max-width: 100%; height: auto;" alt="第 ${i + 1} 页" /></div>`);
        }
        outputContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    @page { size: A4; margin: 2cm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; }
    img { max-width: 100%; height: auto; }
  </style>
</head>
<body>
${pdfImageTags.join('\n')}
</body>
</html>`;
      } else {
        let pdfBody = '';
        if (sourceFormat === 'md') {
          // MD→PDF：使用与 MD→HTML 相同的结构化转换
          const mdLines = text.split('\n');
          let inList = false;
          let inCodeBlock = false;
          for (const line of mdLines) {
            if (line.trim().startsWith('```')) {
              if (inCodeBlock) { pdfBody += '</code></pre>\n'; inCodeBlock = false; }
              else { if (inList) { pdfBody += '</ul>\n'; inList = false; } pdfBody += '<pre><code>'; inCodeBlock = true; }
              continue;
            }
            if (inCodeBlock) { pdfBody += line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '\n'; continue; }
            const trimmed = line.trim();
            if (!trimmed) { if (inList) { pdfBody += '</ul>\n'; inList = false; } continue; }
            const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
            if (headingMatch) {
              if (inList) { pdfBody += '</ul>\n'; inList = false; }
              pdfBody += `<h${headingMatch[1].length}>${inlineMdToHtml(headingMatch[2])}</h${headingMatch[1].length}>\n`;
              continue;
            }
            if (/^[-*+]\s+/.test(trimmed)) {
              if (!inList) { pdfBody += '<ul>\n'; inList = true; }
              pdfBody += `<li>${inlineMdToHtml(trimmed.replace(/^[-*+]\s+/, ''))}</li>\n`;
              continue;
            }
            if (inList) { pdfBody += '</ul>\n'; inList = false; }
            pdfBody += `<p>${inlineMdToHtml(trimmed)}</p>\n`;
          }
          if (inList) pdfBody += '</ul>\n';
          if (inCodeBlock) pdfBody += '</code></pre>\n';
        } else if (sourceFormat === 'html' || sourceFormat === 'htm') {
          // HTML→PDF：提取 body 内容，不重新处理
          const bodyMatch = text.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
          pdfBody = bodyMatch ? bodyMatch[1] : text;
        } else {
          // TXT→PDF：转义后包装为段落
          const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          pdfBody = text.split(/\n\s*\n/).map(p => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br>')}</p>`).join('\n');
        }

        outputContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    @page { size: A4; margin: 2cm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; }
    h1, h2, h3, h4, h5, h6 { color: #333; }
    code { background: #f4f4f4; padding: 2px 6px; border-radius: 3px; }
    pre { background: #f4f4f4; padding: 16px; border-radius: 6px; }
    a { color: #0366d6; }
    ul { padding-left: 2em; }
  </style>
</head>
<body>
${pdfBody}
</body>
</html>`;
      }
      mimeType = 'text/html';
      break;

    case 'docx': {
      const { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, PageBreak } = await import('docx');
      const children: any[] = [];

      if (scannedPDFImages) {
        // 扫描件 PDF：将每页作为图片嵌入 DOCX
        const { images, widths, heights } = scannedPDFImages;

        for (let i = 0; i < images.length; i++) {
          const imgData = await images[i].arrayBuffer();
          // A4 可用宽度 = 11906 - 2*1440 = 9026 twips = 6.27 英寸 = 601.7 px @96dpi
          const pageWidthPx = 602;
          const imgW = widths[i];
          const imgH = heights[i];
          const scale = pageWidthPx / imgW;
          const displayW = Math.round(imgW * scale);
          const displayH = Math.round(imgH * scale);

          children.push(new Paragraph({
            children: [
              new ImageRun({
                data: new Uint8Array(imgData),
                transformation: { width: displayW, height: displayH },
              }),
            ],
          }));

          if (i < images.length - 1) {
            children.push(new Paragraph({ children: [new PageBreak()] }));
          }
        }
      } else {
        // 文本模式：生成文字内容
        const lines = text.split('\n');

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) {
            children.push(new Paragraph({ children: [] }));
            continue;
          }

          if (sourceFormat === 'md') {
            // MD→DOCX：支持所有标题级别和内联格式
            const headingLevels: Record<number, typeof HeadingLevel[keyof typeof HeadingLevel]> = {
              1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3,
              4: HeadingLevel.HEADING_4, 5: HeadingLevel.HEADING_5, 6: HeadingLevel.HEADING_6
            };
            const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
            if (headingMatch) {
              const level = headingMatch[1].length;
              const textRuns = await parseInlineFormatting(headingMatch[2]);
              children.push(new Paragraph({ heading: headingLevels[level], children: textRuns }));
            } else if (/^[-*+]\s+/.test(trimmed)) {
              // 列表项
              const textRuns = await parseInlineFormatting(trimmed.replace(/^[-*+]\s+/, ''));
              children.push(new Paragraph({
                children: [new TextRun({ text: '• ' }), ...textRuns]
              }));
            } else {
              const textRuns = await parseInlineFormatting(trimmed);
              children.push(new Paragraph({ children: textRuns }));
            }
          } else if (sourceFormat === 'html' || sourceFormat === 'htm') {
            // HTML→DOCX：移除标签，保留文本
            const cleanText = trimmed
              .replace(/<br\s*\/?>/gi, '\n')
              .replace(/<[^>]+>/g, '')
              .replace(/&nbsp;/g, ' ')
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&#039;/g, "'");
            if (cleanText.trim()) {
              children.push(new Paragraph({ children: [new TextRun(cleanText.trim())] }));
            }
          } else {
            children.push(new Paragraph({ children: [new TextRun(trimmed)] }));
          }
        }
      }

      const doc = new Document({ sections: [{ children }] });
      const blob = await Packer.toBlob(doc);
      return blob;
    }

    default:
      outputContent = text;
      mimeType = 'text/plain';
  }

  return new Blob([outputContent], { type: mimeType });
};

const App: React.FC = () => {
  const [state, setState] = useState<AppState>('idle');
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [rawFiles, setRawFiles] = useState<File[]>([]);
  const [targetFormat, setTargetFormat] = useState<FileFormat>('docx');
  const [options, setOptions] = useState<ConversionOptions>({
    targetFormat: 'docx',
    pageSize: 'A4',
    margins: 'normal'
  });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<{ success: boolean; outputPath?: string; error?: string } | null>(null);
  const [batchResults, setBatchResults] = useState<BatchResultItem[]>([]);
  const [defaultOutputDir, setDefaultOutputDir] = useState<string>('Downloads');
  const [fileSettings, setFileSettings] = useState<{ targetFormat: FileFormat; outputPath?: string }[]>([]);

  const handleFilesSelected = useCallback((selectedFiles: FileInfo[], files?: File[]) => {
    setFiles(selectedFiles);
    if (files) {
      setRawFiles(files);
    }
    setFileSettings(selectedFiles.map(() => ({ targetFormat })));
    setState('files-selected');
    setResult(null);
  }, [targetFormat]);

  const handleRemoveFile = useCallback((index: number) => {
    setFiles(prev => {
      const newFiles = prev.filter((_, i) => i !== index);
      if (newFiles.length === 0) {
        setState('idle');
      }
      return newFiles;
    });
    setRawFiles(prev => prev.filter((_, i) => i !== index));
    setFileSettings(prev => prev.filter((_, i) => i !== index));
  }, []);

  const handleFileFormatChange = useCallback((index: number, format: FileFormat) => {
    setFileSettings(prev => {
      const next = [...prev];
      next[index] = { ...next[index], targetFormat: format };
      return next;
    });
  }, []);

  const handleFileOutputPathChange = useCallback((index: number, path: string) => {
    setFileSettings(prev => {
      const next = [...prev];
      next[index] = { ...next[index], outputPath: path || undefined };
      return next;
    });
  }, []);

  const handleConvert = useCallback(async () => {
    if (files.length === 0) return;

    setState('converting');
    setBatchResults([]);
    setProgress({ status: 'reading', progress: 0, message: '准备开始...' });

    if (window.electronAPI) {
      try {
        window.electronAPI.onConversionProgress((progress: Progress) => {
          setProgress(progress);
        });

        const results: BatchResultItem[] = [];

        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const settings = fileSettings[i] || { targetFormat };
          setProgress({
            status: 'converting',
            progress: Math.round(((i) / files.length) * 100),
            message: `正在转换 ${i + 1}/${files.length}: ${file.name}`
          });

          try {
            const fileOptions: ConversionOptions = {
              ...options,
              targetFormat: settings.targetFormat,
              outputDir: settings.outputPath ? undefined : defaultOutputDir,
              filename: settings.outputPath || undefined,
            };
            const result = await window.electronAPI.convertFile(file.path, fileOptions);
            if (result.success) {
              results.push({ fileName: file.name, success: true, outputPath: result.outputPath });
            } else {
              results.push({ fileName: file.name, success: false, error: result.error || '转换失败' });
            }
          } catch (err) {
            results.push({ fileName: file.name, success: false, error: err instanceof Error ? err.message : '转换失败' });
          }
        }

        setProgress({ status: 'completed', progress: 100, message: '转换完成' });
        setBatchResults(results);

        const allSuccess = results.every(r => r.success);
        if (allSuccess && results.length === 1) {
          setResult({ success: true, outputPath: results[0].outputPath });
          setState('completed');
        } else if (allSuccess) {
          setResult({ success: true });
          setState('completed');
        } else {
          setState('batch-completed');
        }
      } catch (error) {
        setState('error');
        setResult({
          success: false,
          error: error instanceof Error ? error.message : '转换失败'
        });
      } finally {
        window.electronAPI.removeConversionProgressListener();
      }
    } else {
      if (rawFiles.length === 0) {
        setState('error');
        setResult({ success: false, error: '未找到文件' });
        return;
      }

      const results: BatchResultItem[] = [];

      for (let i = 0; i < rawFiles.length; i++) {
        const file = rawFiles[i];
        const fileInfo = files[i];
        const settings = fileSettings[i] || { targetFormat };

        setProgress({
          status: 'converting',
          progress: Math.round(((i) / rawFiles.length) * 100),
          message: `正在转换 ${i + 1}/${rawFiles.length}: ${fileInfo.name}`
        });

        try {
          const fileFormat = settings.targetFormat;
          const outputBlob = await convertFileInBrowser(file, fileFormat);

          const outputFileName = fileInfo.name.replace(/\.[^/.]+$/, '') + '.' + fileFormat;
          const downloadUrl = URL.createObjectURL(outputBlob);

          const downloadLink = document.createElement('a');
          downloadLink.href = downloadUrl;
          downloadLink.download = outputFileName;
          document.body.appendChild(downloadLink);
          downloadLink.click();
          document.body.removeChild(downloadLink);

          const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
          const homeDir = isMac ? '/Users/用户' : 'C:\\Users\\用户';
          const outputPath = settings.outputPath
            ? settings.outputPath
            : isMac
              ? `${homeDir}/${defaultOutputDir}/${outputFileName}`
              : `${homeDir}\\${defaultOutputDir}\\${outputFileName}`;

          results.push({ fileName: fileInfo.name, success: true, outputPath });

          setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);
        } catch (err) {
          results.push({
            fileName: fileInfo.name,
            success: false,
            error: err instanceof Error ? err.message : '转换失败'
          });
        }
      }

      setProgress({ status: 'completed', progress: 100, message: '转换完成' });
      setBatchResults(results);

      const allSuccess = results.every(r => r.success);
      if (allSuccess && results.length === 1) {
        setResult({ success: true, outputPath: results[0].outputPath });
        setState('completed');
      } else if (allSuccess) {
        setResult({ success: true });
        setState('completed');
      } else {
        setState('batch-completed');
      }
    }
  }, [files, rawFiles, options, fileSettings, targetFormat, defaultOutputDir]);

  const handleOpenFile = useCallback(() => {
    if (result?.outputPath) {
      if (window.electronAPI) {
        window.electronAPI.openFile(result.outputPath);
      } else {
        alert('文件已自动下载到您的下载文件夹，请在下载记录中查看。');
      }
    }
  }, [result]);

  const handleOpenFolder = useCallback(() => {
    if (result?.outputPath) {
      if (window.electronAPI) {
        const folderPath = result.outputPath.substring(0, result.outputPath.lastIndexOf('/'));
        window.electronAPI.openFolder(folderPath);
      } else {
        alert('文件已自动下载到您的下载文件夹，请在下载记录中查看。');
      }
    }
  }, [result]);

  const handleReset = useCallback(() => {
    setState('idle');
    setFiles([]);
    setRawFiles([]);
    setProgress(null);
    setResult(null);
    setBatchResults([]);
    setFileSettings([]);
  }, []);

  return (
    <div className="container">
      <Header />

      {state === 'idle' && (
        <FileDropZone onFilesSelected={handleFilesSelected} />
      )}

      {state === 'files-selected' && (
        <>
          <FileList
            files={files}
            fileSettings={fileSettings}
            onRemove={handleRemoveFile}
            onFormatChange={handleFileFormatChange}
            onOutputPathChange={handleFileOutputPathChange}
          />
          <ConversionSettings
            defaultOutputDir={defaultOutputDir}
            onDefaultOutputDirChange={setDefaultOutputDir}
          />
          <div style={{ textAlign: 'center', marginTop: '20px', display: 'flex', gap: '12px', justifyContent: 'center' }}>
            <button
              className="btn btn-secondary"
              onClick={() => {
                const input = document.createElement('input');
                input.type = 'file';
                input.multiple = true;
                input.accept = '.pdf,.doc,.docx,.md,.html,.htm,.txt';
                input.onchange = async (e) => {
                  const target = e.target as HTMLInputElement;
                  const newFiles = Array.from(target.files || []);
                  if (newFiles.length === 0) return;

                  if (window.electronAPI) {
                    const fileInfos: FileInfo[] = [];
                    for (const f of newFiles) {
                      try {
                        const info = await window.electronAPI.getFileInfo(f.path);
                        fileInfos.push(info);
                      } catch (err) {
                        console.error('Failed to get file info:', err);
                      }
                    }
                    setFiles(prev => [...prev, ...fileInfos]);
                    setFileSettings(prev => [...prev, ...fileInfos.map(() => ({ targetFormat }))]);
                  } else {
                    const fileInfos: FileInfo[] = newFiles.map(f => ({
                      path: f.name,
                      name: f.name,
                      format: getFileFormat(f.name),
                      size: f.size
                    }));
                    setFiles(prev => [...prev, ...fileInfos]);
                    setRawFiles(prev => [...prev, ...newFiles]);
                    setFileSettings(prev => [...prev, ...newFiles.map(() => ({ targetFormat }))]);
                  }
                };
                input.click();
              }}
            >
              继续添加文件
            </button>
            <button
              className="btn btn-primary"
              onClick={handleConvert}
              disabled={files.length === 0}
            >
              {files.length > 1 ? `批量转换 (${files.length} 个文件)` : '开始转换'}
            </button>
          </div>
        </>
      )}

      {state === 'converting' && progress && (
        <ConversionProgress progress={progress} />
      )}

      {state === 'completed' && result && (
        <ConversionResult
          success={true}
          outputPath={result.outputPath}
          onOpenFile={handleOpenFile}
          onOpenFolder={handleOpenFolder}
          onReset={handleReset}
        />
      )}

      {state === 'batch-completed' && (
        <BatchResultList
          results={batchResults}
          onReset={handleReset}
        />
      )}

      {state === 'error' && result && (
        <ConversionResult
          success={false}
          error={result.error}
          onReset={handleReset}
        />
      )}
    </div>
  );
};

export default App;
