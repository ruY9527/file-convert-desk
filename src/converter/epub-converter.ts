import * as fs from 'fs';
import * as path from 'path';
import { ConversionOptions, HtmlToPdfRenderer, PdfHtmlOutput } from '../types';
import { sanitizeHtml } from './html-sanitize';
import { buildPdfHtml } from './pdf-styles';
import { readTextWithEncoding } from './text-encoding';

const asArray = <T>(value: T | T[] | undefined | null): T[] => {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(text: string): string {
  return escapeHtml(text).replace(/'/g, '&apos;');
}

/** 将 HTML 片段规范化为合法 XHTML（闭合常见 void 标签并转义裸 &） */
function toXhtmlBody(html: string): string {
  return sanitizeHtml(html)
    .replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/gi, '&amp;')
    .replace(/<br\s*\/?>/gi, '<br/>')
    .replace(/<hr\s*\/?>/gi, '<hr/>')
    .replace(/<img\b([^>]*?)\/?>/gi, (_, attrs: string) => `<img${attrs.replace(/\s*\/$/, '')}/>`)
    .replace(/<(meta|link|input)\b([^>]*?)\/?>/gi, (_, tag: string, attrs: string) => `<${tag}${attrs.replace(/\s*\/$/, '')}/>`);
}

/** 按 <h1>/<h2> 切分章节；无标题时按单章或字数阈值切分 */
function splitChapters(html: string): { title: string; body: string }[] {
  const pattern = /<h([12])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  const headings: { index: number; title: string }[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    headings.push({ index: match.index, title: match[2].replace(/<[^>]+>/g, '').trim() });
  }

  if (headings.length === 0) {
    const chunks: { title: string; body: string }[] = [];
    const maxChars = 12000;
    for (let i = 0; i < html.length; i += maxChars) {
      chunks.push({ title: `第 ${chunks.length + 1} 章`, body: html.slice(i, i + maxChars) });
    }
    return chunks.length > 0 ? chunks : [{ title: '第 1 章', body: html }];
  }

  const chapters: { title: string; body: string }[] = [];
  const preamble = html.slice(0, headings[0].index).trim();
  if (preamble) chapters.push({ title: '引言', body: preamble });

  headings.forEach((heading, i) => {
    const start = heading.index;
    const end = i + 1 < headings.length ? headings[i + 1].index : html.length;
    chapters.push({ title: heading.title || `第 ${i + 1} 章`, body: html.slice(start, end).trim() });
  });
  return chapters;
}

export class EpubConverter {
  /** 按 spine 顺序读取章节 XHTML，清洗并内联图片为 Base64 */
  async readHtml(filePath: string): Promise<string> {
    const JSZip = (await import('jszip')).default;
    const { XMLParser } = await import('fast-xml-parser');
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: true });

    const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
    const containerXml = await zip.file('META-INF/container.xml')?.async('string');
    if (!containerXml) throw new Error('这不是有效的 EPUB 文件（缺少 container.xml）');

    const container = parser.parse(containerXml);
    const rootfiles = asArray(container?.container?.rootfiles?.rootfile);
    const opfPath = rootfiles.find((r: any) => r?.['@_media-type'] === 'application/oebps-package+xml')?.['@_full-path']
      || rootfiles[0]?.['@_full-path'];
    if (!opfPath) throw new Error('EPUB 缺少 OPF 包路径');

    const opfXml = await zip.file(opfPath)?.async('string');
    if (!opfXml) throw new Error('EPUB 缺少 OPF 文件');
    const opfDir = path.posix.dirname(opfPath);
    const opf = parser.parse(opfXml);
    const packageNode = opf?.package;
    const manifest = asArray(packageNode?.manifest?.item);
    const itemById = new Map<string, string>();
    for (const item of manifest) {
      if (item?.['@_id'] && item?.['@_href']) {
        const resolved = item['@_href'].startsWith('/')
          ? item['@_href'].replace(/^\/+/, '')
          : path.posix.normalize(path.posix.join(opfDir, item['@_href']));
        itemById.set(item['@_id'], resolved);
      }
    }

    const spineRefs = asArray(packageNode?.spine?.itemref);
    const htmlParts: string[] = [];

    for (const ref of spineRefs) {
      const idref = ref?.['@_idref'];
      const chapterPath = idref ? itemById.get(idref) : undefined;
      if (!chapterPath) continue;
      const chapterXml = await zip.file(chapterPath)?.async('string');
      if (!chapterXml) continue;

      let body = chapterXml.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '');
      body = await this.inlineImages(body, path.posix.dirname(chapterPath), zip, parser);
      htmlParts.push(toXhtmlBody(body));
    }

    if (htmlParts.length === 0) throw new Error('EPUB 中没有可读取的章节内容');
    return htmlParts.join('\n');
  }

  /** 将章节中的相对图片路径替换为 data URI，保证离线可读 */
  private async inlineImages(
    html: string,
    chapterDir: string,
    zip: any,
    parser: any
  ): Promise<string> {
    const srcRegex = /(<img\b[^>]*?\bsrc\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi;
    const replacements: { match: string; value: string }[] = [];
    let match: RegExpExecArray | null;

    while ((match = srcRegex.exec(html)) !== null) {
      const src = match[2] || match[3] || '';
      if (!src || /^(data|https?):/i.test(src)) continue;
      const decoded = decodeURIComponent(src.split('#')[0]);
      const imgPath = decoded.startsWith('/')
        ? decoded.replace(/^\/+/, '')
        : path.posix.normalize(path.posix.join(chapterDir, decoded));
      const file = zip.file(imgPath);
      if (!file) continue;
      const data = await file.async('nodebuffer');
      const mime = parser && /\.png$/i.test(imgPath) ? 'image/png'
        : /\.jpe?g$/i.test(imgPath) ? 'image/jpeg'
        : /\.gif$/i.test(imgPath) ? 'image/gif'
        : /\.webp$/i.test(imgPath) ? 'image/webp'
        : 'application/octet-stream';
      replacements.push({ match: match[0], value: `${match[1]}"data:${mime};base64,${data.toString('base64')}"` });
    }

    let result = html;
    for (const rep of replacements) result = result.replace(rep.match, rep.value);
    return result;
  }

  /** 严格按 EPUB3 最小合法结构生成：mimetype 必须第一个且 STORE 无压缩 */
  async generate(
    htmlContent: string,
    options?: ConversionOptions
  ): Promise<Buffer> {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
    zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`);

    const chapters = splitChapters(toXhtmlBody(htmlContent));
    const uid = `urn:uuid:${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const title = escapeXml(options?.epubMeta?.title || '转换文档');
    const author = escapeXml(options?.epubMeta?.author || '未知作者');
    const language = escapeXml(options?.epubMeta?.language || 'zh');
    const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

    const manifestItems: string[] = [
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    ];
    const spineItems: string[] = [];
    const navItems: string[] = [];

    chapters.forEach((chapter, index) => {
      const fileName = `chapter-${index + 1}.xhtml`;
      const id = `chapter-${index + 1}`;
      const chapterTitle = escapeXml(chapter.title);
      zip.file(`OEBPS/${fileName}`, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${language}" lang="${language}">
<head><meta charset="UTF-8"/><title>${chapterTitle}</title></head>
<body>
<h1>${chapterTitle}</h1>
${chapter.body}
</body>
</html>`);
      manifestItems.push(`<item id="${id}" href="${fileName}" media-type="application/xhtml+xml"/>`);
      spineItems.push(`<itemref idref="${id}"/>`);
      navItems.push(`<li><a href="${fileName}">${chapterTitle}</a></li>`);
    });

    zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${language}" lang="${language}">
<head><meta charset="UTF-8"/><title>目录</title></head>
<body><nav epub:type="toc" id="toc"><h1>目录</h1><ol>${navItems.join('')}</ol></nav></body>
</html>`);

    zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">${uid}</dc:identifier>
    <dc:title>${title}</dc:title>
    <dc:creator>${author}</dc:creator>
    <dc:language>${language}</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine>
    ${spineItems.join('\n    ')}
  </spine>
</package>`);

    return await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      mimeType: 'application/epub+zip'
    });
  }

  /** 从已读取的 HTML 生成目标格式 */
  async fromHtml(
    html: string,
    targetFormat: string,
    options: ConversionOptions
  ): Promise<Buffer | PdfHtmlOutput> {
    switch (targetFormat) {
      case 'md': {
        const TurndownService = (await import('turndown')).default;
        return Buffer.from(new TurndownService().turndown(html), 'utf-8');
      }
      case 'html': return Buffer.from(html, 'utf-8');
      case 'txt': return Buffer.from(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), 'utf-8');
      case 'pdf': return { kind: 'pdf-html', html: buildPdfHtml(html, options), options };
      case 'docx': {
        const HTMLConverter = (await import('./html-converter')).HTMLConverter;
        return await new HTMLConverter().toDOCX(html);
      }
      default: throw new Error('不支持的电子书目标格式');
    }
  }

  async convert(
    inputPath: string,
    _sourceFormat: string,
    targetFormat: string,
    options: ConversionOptions,
    _htmlToPdf?: HtmlToPdfRenderer
  ): Promise<Buffer | PdfHtmlOutput> {
    const html = await this.readHtml(inputPath);
    return this.fromHtml(html, targetFormat, options);
  }
}
