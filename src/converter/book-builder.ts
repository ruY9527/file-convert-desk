/**
 * v3.8 阶段 2：多文档合集 → 电子书生成器（Book Builder）。
 * - 支持自然数字序排章（1, 2, 10 而非 1, 10, 2），导入 .md / .docx / .html / .txt；
 * - EPUB 3 严格遵循最小合法结构：mimetype 首条 STORE 无压缩、container.xml、content.opf、nav.xhtml、封面与分章 XHTML；
 * - 章节 HTML 经 sanitizeHtml 安全清洗；PDF 输出支持带中文书签的出版级合并 HTML/PDF 渲染。
 */
import * as fs from 'fs';
import * as path from 'path';
import MarkdownIt from 'markdown-it';
import { UserFacingError } from './errors';
import { readTextWithEncoding } from './text-encoding';
import { sanitizeHtml } from './html-sanitize';
import { DOCXConverter } from './docx-converter';
import { HtmlToPdfRenderer } from '../types';
import { writePdfBookmarks, PdfBookmarkNode } from './pdf-bookmarks';

export interface BookChapterInput {
  filePath: string;
  title?: string;
}

export interface BookMetadata {
  title: string;
  author?: string;
  publisher?: string;
  description?: string;
  language?: string;
  coverImagePath?: string;
}

export interface BuildBookOptions {
  chapters: BookChapterInput[];
  metadata: BookMetadata;
  format: 'epub' | 'pdf';
  outputPath: string;
  htmlToPdf?: HtmlToPdfRenderer;
}

export interface BuildBookResult {
  outputPath: string;
  format: 'epub' | 'pdf';
  chapterCount: number;
  titles: string[];
}

function escapeXml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toXhtmlBody(html: string): string {
  return sanitizeHtml(html)
    .replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/gi, '&amp;')
    .replace(/<br\s*\/?>/gi, '<br/>')
    .replace(/<hr\s*\/?>/gi, '<hr/>')
    .replace(/<img\b([^>]*?)\/?>/gi, (_, attrs: string) => `<img${attrs.replace(/\s*\/$/, '')}/>`)
    .replace(/<(meta|link|input)\b([^>]*?)\/?>/gi, (_, tag: string, attrs: string) => `<${tag}${attrs.replace(/\s*\/$/, '')}/>`);
}

/** 按自然数字序对文件路径排序（01, 2, 10） */
export function sortChaptersNaturally(paths: string[]): string[] {
  return [...paths].sort((a, b) =>
    path.basename(a).localeCompare(path.basename(b), undefined, { numeric: true, sensitivity: 'base' })
  );
}

async function readChapterHtml(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.md' || ext === '.markdown') {
    const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
    return md.render(readTextWithEncoding(filePath));
  }
  if (ext === '.docx') {
    const docx = new DOCXConverter();
    return docx.readAsHTML(filePath);
  }
  if (ext === '.html' || ext === '.htm') {
    return sanitizeHtml(readTextWithEncoding(filePath));
  }
  const text = readTextWithEncoding(filePath);
  return text
    .split(/\r?\n\s*\r?\n/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => `<p>${escapeXml(p).replace(/\r?\n/g, '<br/>')}</p>`)
    .join('\n');
}

function guessImageMime(filePath: string): { mime: string; ext: string } {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return { mime: 'image/jpeg', ext: 'jpg' };
  if (ext === '.webp') return { mime: 'image/webp', ext: 'webp' };
  return { mime: 'image/png', ext: 'png' };
}

/** 构建多章节 EPUB 3 或带中文书签的 PDF */
export async function buildBook(options: BuildBookOptions): Promise<BuildBookResult> {
  if (!Array.isArray(options.chapters) || options.chapters.length === 0) {
    throw new UserFacingError('请至少添加一个章节文件');
  }
  const bookTitle = (options.metadata?.title || '').trim();
  if (!bookTitle) throw new UserFacingError('请填写书名');
  const outputPath = path.resolve((options.outputPath || '').trim());
  if (!options.outputPath || !options.outputPath.trim()) {
    throw new UserFacingError('请指定输出文件路径');
  }

  const loadedChapters: { title: string; bodyHtml: string }[] = [];
  for (let i = 0; i < options.chapters.length; i += 1) {
    const item = options.chapters[i];
    if (!fs.existsSync(item.filePath)) {
      throw new UserFacingError(`找不到章节文件：${item.filePath}`);
    }
    const defaultTitle = path.basename(item.filePath, path.extname(item.filePath));
    const title = (item.title || defaultTitle || `第 ${i + 1} 章`).trim();
    const bodyHtml = await readChapterHtml(item.filePath);
    loadedChapters.push({ title, bodyHtml });
  }

  const lang = (options.metadata.language || 'zh-CN').trim();
  const author = (options.metadata.author || '').trim();
  const publisher = (options.metadata.publisher || '').trim();
  const description = (options.metadata.description || '').trim();
  const coverPath = options.metadata.coverImagePath && fs.existsSync(options.metadata.coverImagePath)
    ? options.metadata.coverImagePath
    : undefined;

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  if (options.format === 'epub') {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();

    // EPUB3 强制要求 mimetype 为首个条目且无压缩 STORE
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
    );

    zip.file(
      'OEBPS/style.css',
      'body { font-family: sans-serif; line-height: 1.7; padding: 0 4%; } h1, h2, h3 { line-height: 1.3; } img { max-width: 100%; height: auto; }'
    );

    const manifestItems: string[] = [
      '<item id="style" href="style.css" media-type="text/css"/>',
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    ];
    const spineItems: string[] = [];
    const navItems: string[] = [];

    if (coverPath) {
      const { mime, ext } = guessImageMime(coverPath);
      const coverName = `cover.${ext}`;
      zip.file(`OEBPS/${coverName}`, fs.readFileSync(coverPath));
      manifestItems.push(`<item id="cover-image" href="${coverName}" media-type="${mime}" properties="cover-image"/>`);
      manifestItems.push('<item id="cover-page" href="cover.xhtml" media-type="application/xhtml+xml"/>');
      spineItems.push('<itemref idref="cover-page"/>');
      zip.file(
        'OEBPS/cover.xhtml',
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(lang)}">
<head><title>${escapeXml(bookTitle)}</title><meta charset="utf-8"/></head>
<body style="text-align:center;margin:0;padding:10% 5%;">
  <img src="${coverName}" alt="${escapeXml(bookTitle)}" style="max-height:70vh;"/>
  <h1>${escapeXml(bookTitle)}</h1>
  ${author ? `<p>${escapeXml(author)}</p>` : ''}
</body></html>`
      );
    }

    loadedChapters.forEach((ch, idx) => {
      const id = `ch${idx + 1}`;
      const href = `chapter-${idx + 1}.xhtml`;
      manifestItems.push(`<item id="${id}" href="${href}" media-type="application/xhtml+xml"/>`);
      spineItems.push(`<itemref idref="${id}"/>`);
      navItems.push(`<li><a href="${href}">${escapeXml(ch.title)}</a></li>`);

      zip.file(
        `OEBPS/${href}`,
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(lang)}">
<head>
  <title>${escapeXml(ch.title)}</title>
  <meta charset="utf-8"/>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <h1>${escapeXml(ch.title)}</h1>
  ${toXhtmlBody(ch.bodyHtml)}
</body></html>`
      );
    });

    zip.file(
      'OEBPS/nav.xhtml',
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(lang)}">
<head><title>目录</title><meta charset="utf-8"/></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>${escapeXml(bookTitle)}</h1>
    <ol>${navItems.join('\n')}</ol>
  </nav>
</body></html>`
    );

    const bookId = `urn:uuid:fcd-${Date.now()}`;
    const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${bookId}</dc:identifier>
    <dc:title>${escapeXml(bookTitle)}</dc:title>
    <dc:language>${escapeXml(lang)}</dc:language>
    ${author ? `<dc:creator>${escapeXml(author)}</dc:creator>` : ''}
    ${publisher ? `<dc:publisher>${escapeXml(publisher)}</dc:publisher>` : ''}
    ${description ? `<dc:description>${escapeXml(description)}</dc:description>` : ''}
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine>
    ${spineItems.join('\n    ')}
  </spine>
</package>`;
    zip.file('OEBPS/content.opf', opf);

    const buffer = await zip.generateAsync({ type: 'nodebuffer' });
    fs.writeFileSync(outputPath, buffer);
    return {
      outputPath,
      format: 'epub',
      chapterCount: loadedChapters.length,
      titles: loadedChapters.map(c => c.title)
    };
  }

  // PDF 输出
  if (!options.htmlToPdf) {
    throw new UserFacingError('生成电子书 PDF 需要桌面端渲染引擎；命令行请使用 --format epub');
  }

  const coverHtml = coverPath
    ? (() => {
        const { mime } = guessImageMime(coverPath);
        const b64 = fs.readFileSync(coverPath).toString('base64');
        return `<section style="page-break-after:always;text-align:center;padding-top:12%;">
          <img src="data:${mime};base64,${b64}" style="max-width:70%;max-height:60vh;"/>
          <h1 style="margin-top:24px;">${escapeXml(bookTitle)}</h1>
          ${author ? `<p style="color:#555;">${escapeXml(author)}</p>` : ''}
          ${description ? `<p style="max-width:80%;margin:16px auto;color:#666;">${escapeXml(description)}</p>` : ''}
        </section>`;
      })()
    : `<section style="page-break-after:always;text-align:center;padding-top:28%;">
        <h1 style="font-size:32px;">${escapeXml(bookTitle)}</h1>
        ${author ? `<p style="font-size:16px;color:#555;margin-top:12px;">${escapeXml(author)}</p>` : ''}
        ${publisher ? `<p style="font-size:13px;color:#777;margin-top:8px;">${escapeXml(publisher)}</p>` : ''}
        ${description ? `<p style="max-width:75%;margin:24px auto;color:#666;line-height:1.7;">${escapeXml(description)}</p>` : ''}
      </section>`;

  const chaptersHtml = loadedChapters
    .map(ch => `<section style="page-break-before:always;"><h1>${escapeXml(ch.title)}</h1>${ch.bodyHtml}</section>`)
    .join('\n');

  const fullHtml = `<!DOCTYPE html><html lang="${escapeXml(lang)}"><head><meta charset="utf-8"/>
    <title>${escapeXml(bookTitle)}</title>
    <style>
      body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; line-height: 1.75; color: #1e293b; font-size: 13px; }
      h1 { font-size: 22px; margin-bottom: 14px; }
      h2 { font-size: 17px; }
      img { max-width: 100%; height: auto; }
      pre { background: #f8fafc; padding: 10px; border-radius: 4px; overflow-x: auto; }
      table { border-collapse: collapse; width: 100%; margin: 12px 0; }
      th, td { border: 1px solid #cbd5e1; padding: 6px 8px; }
    </style>
  </head><body>${coverHtml}${chaptersHtml}</body></html>`;

  const tempPdf = `${outputPath}.tmp.pdf`;
  const pdfBuf = await options.htmlToPdf(fullHtml, { targetFormat: 'pdf', pageSize: 'A4', pageOrientation: 'portrait' });
  fs.writeFileSync(tempPdf, pdfBuf);
  try {
    const bookmarks: PdfBookmarkNode[] = loadedChapters.map((ch, idx) => ({
      title: ch.title,
      page: idx + 2
    }));
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(fs.readFileSync(tempPdf));
    const maxPage = doc.getPageCount();
    const safeBookmarks = bookmarks.map(b => ({ ...b, page: Math.min(b.page, Math.max(1, maxPage)) }));
    await writePdfBookmarks(tempPdf, outputPath, safeBookmarks);
  } finally {
    try { if (fs.existsSync(tempPdf)) fs.unlinkSync(tempPdf); } catch { /* ignore */ }
  }

  return {
    outputPath,
    format: 'pdf',
    chapterCount: loadedChapters.length,
    titles: loadedChapters.map(c => c.title)
  };
}
