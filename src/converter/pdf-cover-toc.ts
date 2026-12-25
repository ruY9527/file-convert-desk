/**
 * v4.8 阶段 2：PDF 封面页与可点击目录页生成器（Cover & TOC）。
 * 100% 离线、零新增依赖：基于 pdf-lib 低层 API 生成 A4 封面页、带点线页码与 /Link 跳转注解的目录页，
 * 并自动偏移正文页码。
 */
import * as fs from 'fs';
import * as path from 'path';

export interface PdfTocEntry {
  title: string;
  /** 正文原始 1-based 页码（生成目录后会自动加上前置页偏移） */
  page: number;
  level?: 1 | 2 | 3;
}

export interface PdfCoverTocOptions {
  inputPath: string;
  outputPath: string;
  cover?: {
    title: string;
    subtitle?: string;
    author?: string;
    date?: string;
    accentColor?: string;
  };
  toc?: {
    heading?: string;
    entries: PdfTocEntry[];
  };
}

export interface PdfCoverTocResult {
  outputPath: string;
  addedCoverPages: number;
  addedTocPages: number;
  totalPages: number;
  tocLinkCount: number;
}

const A4_W = 595.28;
const A4_H = 841.89;
const ITEMS_PER_TOC_PAGE = 26;

function parseHexRgb(hex: string | undefined): [number, number, number] {
  const m = (hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return [0.15, 0.39, 0.92];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** 将非 WinAnsi 字符替换或保留 ASCII 安全渲染（标准 Helvetica 字体防抛错） */
function safePdfText(text: string): string {
  return (text || '').replace(/[^\x20-\x7e]/g, '?');
}

/** 为 PDF 开头插入 A4 封面页与带可点击 /Link 注解的目录页 */
export async function generatePdfCoverAndToc(options: PdfCoverTocOptions): Promise<PdfCoverTocResult> {
  const src = path.resolve(options.inputPath);
  const dst = path.resolve(options.outputPath);
  if (!fs.existsSync(src)) throw new Error(`找不到 PDF 文件：${src}`);
  if (src === dst) throw new Error('输出路径不能与源文件相同，已拒绝覆盖原文件');

  const { PDFDocument, PDFName, StandardFonts, rgb } = await import('pdf-lib');
  const srcDoc = await PDFDocument.load(fs.readFileSync(src), { ignoreEncryption: false });
  const outDoc = await PDFDocument.create();
  const fontRegular = await outDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await outDoc.embedFont(StandardFonts.HelveticaBold);

  const hasCover = Boolean(options.cover && options.cover.title?.trim());
  const tocEntries = options.toc?.entries?.filter(e => e && e.title?.trim() && e.page >= 1) || [];
  const addedCoverPages = hasCover ? 1 : 0;
  const addedTocPages = tocEntries.length > 0 ? Math.ceil(tocEntries.length / ITEMS_PER_TOC_PAGE) : 0;
  const pageOffset = addedCoverPages + addedTocPages;

  // 1. 封面页
  if (hasCover && options.cover) {
    const coverPage = outDoc.addPage([A4_W, A4_H]);
    const [r, g, b] = parseHexRgb(options.cover.accentColor);
    coverPage.drawRectangle({ x: 0, y: A4_H - 18, width: A4_W, height: 18, color: rgb(r, g, b) });
    coverPage.drawRectangle({ x: 48, y: A4_H - 250, width: 6, height: 120, color: rgb(r, g, b) });
    coverPage.drawText(safePdfText(options.cover.title), {
      x: 72,
      y: A4_H - 175,
      size: 28,
      font: fontBold,
      color: rgb(0.08, 0.12, 0.2)
    });
    if (options.cover.subtitle) {
      coverPage.drawText(safePdfText(options.cover.subtitle), {
        x: 72,
        y: A4_H - 215,
        size: 14,
        font: fontRegular,
        color: rgb(0.35, 0.4, 0.48)
      });
    }
    const metaLines: string[] = [];
    if (options.cover.author) metaLines.push(`Author: ${safePdfText(options.cover.author)}`);
    if (options.cover.date) metaLines.push(`Date: ${safePdfText(options.cover.date)}`);
    metaLines.forEach((line, idx) => {
      coverPage.drawText(line, {
        x: 72,
        y: 120 - idx * 20,
        size: 11,
        font: fontRegular,
        color: rgb(0.4, 0.45, 0.52)
      });
    });
  }

  // 2. 预创建目录页占位，拷贝正文后再写入 /Link 跳转引用（保证目标页 Ref 合法）
  const tocPages = [];
  for (let i = 0; i < addedTocPages; i += 1) {
    tocPages.push(outDoc.addPage([A4_W, A4_H]));
  }

  const copiedPages = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
  for (const page of copiedPages) outDoc.addPage(page);

  const allPages = outDoc.getPages();
  let tocLinkCount = 0;

  // 3. 绘制目录条目与可点击 /Link 注解
  for (let pIdx = 0; pIdx < tocPages.length; pIdx += 1) {
    const page = tocPages[pIdx];
    const heading = safePdfText(options.toc?.heading || 'Table of Contents');
    page.drawText(heading, { x: 56, y: A4_H - 72, size: 20, font: fontBold, color: rgb(0.1, 0.14, 0.22) });
    page.drawLine({ start: { x: 56, y: A4_H - 84 }, end: { x: A4_W - 56, y: A4_H - 84 }, thickness: 1, color: rgb(0.8, 0.84, 0.9) });

    const slice = tocEntries.slice(pIdx * ITEMS_PER_TOC_PAGE, (pIdx + 1) * ITEMS_PER_TOC_PAGE);
    slice.forEach((entry, idx) => {
      const y = A4_H - 120 - idx * 24;
      const indent = ((entry.level || 1) - 1) * 16;
      const finalPageNum = Math.min(allPages.length, Math.max(1, entry.page + pageOffset));
      const label = safePdfText(entry.title).slice(0, 65);
      const pageLabel = String(finalPageNum);

      page.drawText(label, { x: 56 + indent, y, size: 11, font: fontRegular, color: rgb(0.15, 0.2, 0.3) });
      page.drawText(pageLabel, { x: A4_W - 76, y, size: 11, font: fontRegular, color: rgb(0.25, 0.35, 0.5) });

      const targetPage = allPages[finalPageNum - 1];
      if (targetPage) {
        const linkAnnot = outDoc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [56 + indent, y - 3, A4_W - 56, y + 12],
          Border: [0, 0, 0],
          Dest: [targetPage.ref, 'XYZ', null, null, null]
        });
        const linkRef = outDoc.context.register(linkAnnot);
        const existingAnnots = page.node.lookup(PDFName.of('Annots'));
        if (existingAnnots && typeof (existingAnnots as unknown as { push?: unknown }).push === 'function') {
          (existingAnnots as unknown as { push: (r: unknown) => void }).push(linkRef);
        } else {
          page.node.set(PDFName.of('Annots'), outDoc.context.obj([linkRef]));
        }
        tocLinkCount += 1;
      }
    });
  }

  const outBytes = await outDoc.save();
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, outBytes);

  return {
    outputPath: dst,
    addedCoverPages,
    addedTocPages,
    totalPages: allPages.length,
    tocLinkCount
  };
}
