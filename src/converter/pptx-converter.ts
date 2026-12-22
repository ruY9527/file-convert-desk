import * as fs from 'fs';
import * as path from 'path';
import { ConversionOptions, HtmlToPdfRenderer, PdfHtmlOutput } from '../types';
import { buildPdfHtml } from './pdf-styles';
import { escapeTableCell } from './markdown-table';

export interface SlideData {
  index: number;
  title?: string;
  paragraphs: string[];
  tables: string[][][];
  notes?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const asArray = <T>(value: T | T[] | undefined | null): T[] => {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
};

/** 递归收集 OpenXML 节点下所有 <a:t> 文本运行 */
function collectTextRuns(node: any): string[] {
  if (node == null) return [];
  if (typeof node === 'string' || typeof node === 'number') return [];
  if (Array.isArray(node)) return node.flatMap(collectTextRuns);
  const results: string[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'a:t') {
      const text = typeof value === 'string' ? value
        : (value && typeof value === 'object' && '#text' in (value as any) ? String((value as any)['#text']) : '');
      if (text) results.push(text);
    } else if (key !== '@_' && key !== '#text') {
      results.push(...collectTextRuns(value));
    }
  }
  return results;
}

/** 将 <a:p> 段落列表拼为文本行 */
function paragraphsToLines(paragraphs: any[]): string[] {
  return asArray(paragraphs)
    .map(p => collectTextRuns(p).join('').trim())
    .filter(line => line.length > 0);
}

/** 解析 .rels 文件，返回 id → 目标路径 */
function parseRels(xml: string, parser: any): Map<string, { type: string; target: string }> {
  const parsed = parser.parse(xml);
  const rels = asArray(parsed?.Relationships?.Relationship);
  const map = new Map<string, { type: string; target: string }>();
  for (const rel of rels) {
    if (rel?.['@_Id']) {
      map.set(rel['@_Id'], {
        type: String(rel['@_Type'] || ''),
        target: String(rel['@_Target'] || '')
      });
    }
  }
  return map;
}

/** 将 rels 中的 Target 解析为 zip 内绝对路径 */
function resolveZipTarget(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.replace(/^\/+/, '');
  return path.posix.normalize(path.posix.join(baseDir, target));
}

export class PPTXConverter {
  async readSlides(filePath: string): Promise<SlideData[]> {
    const JSZip = (await import('jszip')).default;
    const { XMLParser } = await import('fast-xml-parser');
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: true });

    const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
    const presentationXml = await zip.file('ppt/presentation.xml')?.async('string');
    const presentationRelsXml = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string');
    if (!presentationXml || !presentationRelsXml) {
      throw new Error('这不是有效的 PPTX 文件（缺少 presentation.xml）');
    }

    const presentation = parser.parse(presentationXml);
    const rels = parseRels(presentationRelsXml, parser);
    const slideIds = asArray(presentation?.['p:presentation']?.['p:sldIdLst']?.['p:sldId']);

    const slides: SlideData[] = [];
    for (let i = 0; i < slideIds.length; i += 1) {
      const relId = slideIds[i]?.['@_r:id'];
      const rel = relId ? rels.get(relId) : undefined;
      if (!rel) continue;
      const slidePath = resolveZipTarget('ppt', rel.target);
      const slideXml = await zip.file(slidePath)?.async('string');
      if (!slideXml) continue;
      slides.push(await this.parseSlide(slideXml, slidePath, zip, parser));
    }
    return slides;
  }

  private async parseSlide(
    slideXml: string,
    slidePath: string,
    zip: any,
    parser: any
  ): Promise<SlideData> {
    const slide = parser.parse(slideXml);
    const root = slide?.['p:sld'];
    const shapes = asArray(root?.['p:cSld']?.['p:spTree']?.['p:sp']);
    const frames = asArray(root?.['p:cSld']?.['p:spTree']?.['p:graphicFrame']);

    let title: string | undefined;
    const paragraphs: string[] = [];

    for (const shape of shapes) {
      const ph = shape?.['p:nvSpPr']?.['p:nvPr']?.['p:ph'];
      const phType = ph?.['@_type'];
      const lines = paragraphsToLines(shape?.['p:txBody']?.['a:p']);
      if (lines.length === 0) continue;
      if ((phType === 'title' || phType === 'ctrTitle') && !title) {
        title = lines.join(' ');
      } else {
        paragraphs.push(...lines);
      }
    }

    const tables: string[][][] = [];
    for (const frame of frames) {
      const tbl = frame?.['a:graphic']?.['a:graphicData']?.['p:tbl'];
      if (!tbl) continue;
      const rows = asArray(tbl['a:tr']).map((tr: any) =>
        asArray(tr['a:tc']).map((tc: any) => paragraphsToLines(tc?.['a:txBody']?.['a:p']).join('\n'))
      );
      if (rows.length > 0) tables.push(rows);
    }

    // 通过 slide 的 .rels 定位 notesSlide，保持顺序无关
    const slideDir = path.posix.dirname(slidePath);
    const slideBase = path.posix.basename(slidePath);
    const relsPath = path.posix.join(slideDir, '_rels', `${slideBase}.rels`);
    let notes: string | undefined;
    const slideRelsXml = await zip.file(relsPath)?.async('string');
    if (slideRelsXml) {
      const slideRels = parseRels(slideRelsXml, parser);
      for (const rel of slideRels.values()) {
        if (rel.type.includes('/notesSlide')) {
          const notesPath = resolveZipTarget(slideDir, rel.target);
          const notesXml = await zip.file(notesPath)?.async('string');
          if (notesXml) {
            const notesDoc = parser.parse(notesXml);
            const notesShapes = asArray(notesDoc?.['p:notes']?.['p:cSld']?.['p:spTree']?.['p:sp']);
            const notesLines: string[] = [];
            for (const shape of notesShapes) {
              const phType = shape?.['p:nvSpPr']?.['p:nvPr']?.['p:ph']?.['@_type'];
              if (phType === 'sldNum' || phType === 'hdr' || phType === 'ftr') continue;
              notesLines.push(...paragraphsToLines(shape?.['p:txBody']?.['a:p']));
            }
            notes = notesLines.join('\n');
          }
          break;
        }
      }
    }

    return { index: 0, title, paragraphs, tables, notes };
  }

  toMarkdown(slides: SlideData[]): Buffer {
    const parts: string[] = [];
    slides.forEach((slide, index) => {
      parts.push(`## 第 ${index + 1} 页：${slide.title || '无标题'}\n`);
      if (slide.paragraphs.length > 0) {
        parts.push(slide.paragraphs.map(line => `- ${line}`).join('\n') + '\n');
      }
      for (const table of slide.tables) {
        table.forEach((row, rowIndex) => {
          parts.push(`| ${row.map(cell => escapeTableCell(cell) || ' ').join(' | ')} |`);
          if (rowIndex === 0) parts.push(`| ${row.map(() => '---').join(' | ')} |`);
        });
        parts.push('');
      }
      if (slide.notes) {
        parts.push(`> 备注：${slide.notes.replace(/\n/g, '\n> ')}\n`);
      }
      parts.push('');
    });
    return Buffer.from(parts.join('\n').trim() + '\n', 'utf-8');
  }

  toHtml(slides: SlideData[]): string {
    const cards = slides.map((slide, index) => {
      const title = `<h2>第 ${index + 1} 页：${escapeHtml(slide.title || '无标题')}</h2>`;
      const body = slide.paragraphs.map(line => `<p>${escapeHtml(line)}</p>`).join('\n');
      const tables = slide.tables.map(table => {
        const rows = table.map((row, rowIndex) => {
          const tag = rowIndex === 0 ? 'th' : 'td';
          return `<tr>${row.map(cell => `<${tag}>${escapeHtml(cell).replace(/\n/g, '<br>')}</${tag}>`).join('')}</tr>`;
        }).join('\n');
        return `<table>\n${rows}\n</table>`;
      }).join('\n');
      const notes = slide.notes
        ? `<blockquote><strong>备注：</strong>${escapeHtml(slide.notes).replace(/\n/g, '<br>')}</blockquote>`
        : '';
      return `<section class="slide">${title}${body}${tables}${notes}</section>`;
    }).join('\n');

    const style = `
      .slide { page-break-after: always; break-after: page; margin-bottom: 2em; padding-bottom: 1em; border-bottom: 1px solid #eaecef; }
      .slide:last-child { page-break-after: auto; break-after: auto; }
      table { border-collapse: collapse; width: 100%; margin: 1em 0; }
      th, td { border: 1px solid #dfe2e5; padding: 6px 10px; }
      th { background: #f6f8fa; }
      blockquote { border-left: 3px solid #dfe2e5; padding-left: 1em; color: #6a737d; }
    `;
    return `<style>${style}</style>\n${cards}`;
  }

  toText(slides: SlideData[]): Buffer {
    const parts = slides.map((slide, index) => {
      const lines = [`=== 第 ${index + 1} 页：${slide.title || '无标题'} ===`];
      lines.push(...slide.paragraphs);
      for (const table of slide.tables) {
        lines.push(...table.map(row => row.join('\t')));
      }
      if (slide.notes) lines.push(`备注：${slide.notes}`);
      return lines.join('\n');
    });
    return Buffer.from(parts.join('\n\n') + '\n', 'utf-8');
  }

  async toDocx(slides: SlideData[]): Promise<Buffer> {
    const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, HeadingLevel } = await import('docx');
    const children: any[] = [];
    slides.forEach((slide, index) => {
      children.push(new Paragraph({
        text: `第 ${index + 1} 页：${slide.title || '无标题'}`,
        heading: HeadingLevel.HEADING_2
      }));
      for (const line of slide.paragraphs) {
        children.push(new Paragraph({ children: [new TextRun({ text: line })] }));
      }
      for (const table of slide.tables) {
        const rows = table.map((row, rowIndex) => new TableRow({
          tableHeader: rowIndex === 0,
          children: row.map(cell => new TableCell({
            width: { size: Math.round(100 / Math.max(1, row.length)), type: WidthType.PERCENTAGE },
            children: [new Paragraph({ text: cell })]
          }))
        }));
        children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
      }
      if (slide.notes) {
        children.push(new Paragraph({ children: [new TextRun({ text: `备注：${slide.notes}`, italics: true })] }));
      }
      children.push(new Paragraph({ text: '' }));
    });
    const doc = new Document({ sections: [{ properties: {}, children }] });
    return await Packer.toBuffer(doc);
  }

  async convert(
    inputPath: string,
    targetFormat: string,
    options: ConversionOptions,
    _htmlToPdf?: HtmlToPdfRenderer
  ): Promise<Buffer | PdfHtmlOutput> {
    const slides = await this.readSlides(inputPath);
    slides.forEach((slide, index) => { slide.index = index + 1; });

    switch (targetFormat) {
      case 'md': return this.toMarkdown(slides);
      case 'html': return Buffer.from(this.toHtml(slides), 'utf-8');
      case 'txt': return this.toText(slides);
      case 'docx': return await this.toDocx(slides);
      case 'pdf': return { kind: 'pdf-html', html: buildPdfHtml(this.toHtml(slides), options), options };
      default: throw new Error('不支持的演示文稿目标格式');
    }
  }
}
