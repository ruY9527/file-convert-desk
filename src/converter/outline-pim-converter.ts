/**
 * 大纲与个人日程/通讯录转换（v3.1 阶段 1）：
 * - .opml ↔ Markdown（缩进列表 / H1-H6 标题双风格）
 * - .ics（iCalendar）/ .vcf（vCard）解析为 SheetData 复用表格输出链路
 * 纯 JS + 复用 fast-xml-parser，显式剥离 DTD/外部实体防 XXE。
 */
import { ConversionOptions, PdfHtmlOutput } from '../types';
import { readTextWithEncoding } from './text-encoding';
import { buildPdfHtml } from './pdf-styles';
import { HTMLConverter } from './html-converter';
import { SpreadsheetConverter, SheetData } from './spreadsheet-converter';
import { parseXmlSafe, decodeXmlEntities } from './xml-safe';

export interface OpmlNode {
  text: string;
  note?: string;
  children: OpmlNode[];
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export { decodeXmlEntities };

const asArray = <T>(value: T | T[] | undefined | null): T[] => {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
};

function parseOpmlOutline(node: any): OpmlNode {
  const text = decodeXmlEntities(String(node?.['@_text'] ?? node?.['@_title'] ?? '')).trim();
  const noteRaw = node?.['@_description'] ?? node?.['@__note'] ?? node?.['@_note'];
  const note = noteRaw != null ? decodeXmlEntities(String(noteRaw)).trim() : undefined;
  return {
    text,
    note,
    children: asArray(node?.outline).map(parseOpmlOutline)
  };
}

/** 解析 OPML 2.0 解析为大纲树 */
export function parseOpml(xml: string): OpmlNode[] {
  const parsed = parseXmlSafe(xml);
  const body = parsed?.opml?.body;
  if (!body) return [];
  return asArray(body.outline).map(parseOpmlOutline);
}

export function opmlToMarkdown(nodes: OpmlNode[], style: 'list' | 'heading' = 'list'): string {
  const lines: string[] = [];
  const visit = (list: OpmlNode[], depth: number) => {
    for (const node of list) {
      if (style === 'heading' && depth < 6) {
        lines.push(`${'#'.repeat(depth + 1)} ${node.text}`);
      } else {
        lines.push(`${'  '.repeat(depth)}- ${node.text}`);
      }
      if (node.note) {
        lines.push(`${'  '.repeat(depth + 1)}> ${node.note}`);
      }
      visit(node.children, depth + 1);
    }
  };
  visit(nodes, 0);
  return lines.join('\n') + (lines.length ? '\n' : '');
}

/** 解析 Markdown 缩进列表或标题层级为大纲树 */
export function markdownToOpmlNodes(md: string): OpmlNode[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const root: OpmlNode[] = [];
  const stack: { depth: number; node: OpmlNode }[] = [];
  let lastHeadingDepth: number | null = null;

  const pushNode = (depth: number, node: OpmlNode) => {
    while (stack.length > 0 && stack[stack.length - 1].depth >= depth) stack.pop();
    if (stack.length === 0) root.push(node);
    else stack[stack.length - 1].node.children.push(node);
    stack.push({ depth, node });
  };

  for (const line of lines) {
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (heading) {
      lastHeadingDepth = heading[1].length - 1;
      pushNode(lastHeadingDepth, { text: heading[2].trim(), children: [] });
      continue;
    }
    const listItem = line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.+?)\s*$/);
    if (listItem) {
      const indent = listItem[1].replace(/\t/g, '  ').length;
      // 紧跟标题的列表挂在标题之下；纯列表从 0 层开始
      const base = lastHeadingDepth == null ? 0 : lastHeadingDepth + 1;
      const depth = base + Math.floor(indent / 2);
      pushNode(depth, { text: listItem[2].trim(), children: [] });
      continue;
    }
    const quote = line.match(/^\s*>\s+(.+?)\s*$/);
    if (quote && stack.length > 0) {
      const target = stack[stack.length - 1].node;
      target.note = target.note ? `${target.note}\n${quote[1]}` : quote[1];
    }
  }
  return root;
}

export function opmlNodesToXml(nodes: OpmlNode[]): string {
  const render = (list: OpmlNode[], indent: string): string => list.map(node => {
    const attrs = [`text="${escapeXml(node.text)}"`];
    if (node.note) attrs.push(`_note="${escapeXml(node.note)}"`);
    if (node.children.length === 0) return `${indent}<outline ${attrs.join(' ')}/>`;
    return `${indent}<outline ${attrs.join(' ')}>\n${render(node.children, indent + '  ')}\n${indent}</outline>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head>\n    <title>Exported by File Convert Desk</title>\n  </head>\n  <body>\n${render(nodes, '    ')}\n  </body>\n</opml>\n`;
}

export function markdownToOpml(md: string): string {
  return opmlNodesToXml(markdownToOpmlNodes(md));
}

/** 还原 iCalendar / vCard 的 CRLF + 空格/制表符折行 */
function unfoldLines(raw: string): string[] {
  return raw.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').replace(/^\uFEFF/, '').split('\n');
}

/** 还原 iCalendar 文本转义：\n / \N / \, / \; / \\ */
function unescapeIcsValue(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_, ch: string) =>
    ch === 'n' || ch === 'N' ? '\n' : ch);
}

/** 解析 iCalendar 日期时间（YYYYMMDDTHHMMSSZ / YYYYMMDDTHHMMSS / YYYYMMDD） */
export function formatIcsDate(value: string): string {
  const clean = value.trim().replace(/^.*?:/, '');
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
  if (!m) return value;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return date;
  const time = `${m[4]}:${m[5]}:${m[6]}`;
  return m[7] ? `${date} ${time} UTC` : `${date} ${time}`;
}

/** 解析 RFC 2047 =?UTF-8?Q?...?= 与 QUOTED-PRINTABLE 字节序列 */
export function decodeQuotedPrintableUtf8(value: string): string {
  if (!value) return '';
  // RFC 2047 编码字
  const rfc2047 = value.replace(/=\?([^?]+)\?([QqBb])\?([^?]*)\?=/g, (_, charset: string, method: string, encoded: string) => {
    const bytes: number[] = [];
    if (/^B$/i.test(method)) {
      const buf = Buffer.from(encoded.replace(/\s/g, ''), 'base64');
      bytes.push(...buf);
    } else {
      for (let i = 0; i < encoded.length; i += 1) {
        if (encoded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(encoded.slice(i + 1, i + 3))) {
          bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
          i += 2;
        } else if (encoded[i] === '_') {
          bytes.push(0x20);
        } else {
          bytes.push(...Buffer.from(encoded[i], 'utf-8'));
        }
      }
    }
    try {
      return Buffer.from(bytes).toString(/utf-?8/i.test(charset) ? 'utf-8' : (charset as BufferEncoding));
    } catch {
      return Buffer.from(bytes).toString('utf-8');
    }
  });
  if (!/=[0-9A-Fa-f]{2}|=\r?\n/.test(rfc2047)) return rfc2047;

  const bytes: number[] = [];
  let i = 0;
  while (i < rfc2047.length) {
    const ch = rfc2047[i];
    if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(rfc2047.slice(i + 1, i + 3))) {
      bytes.push(parseInt(rfc2047.slice(i + 1, i + 3), 16));
      i += 3;
    } else if (ch === '=' && (rfc2047[i + 1] === '\n' || rfc2047.slice(i + 1, i + 3) === '\r\n')) {
      i += rfc2047[i + 1] === '\r' ? 3 : 2;
    } else {
      bytes.push(...Buffer.from(ch, 'utf-8'));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf-8');
}

function splitIcsProperty(line: string): { key: string; value: string } | null {
  const idx = line.indexOf(':');
  if (idx < 0) return null;
  const head = line.slice(0, idx).toUpperCase();
  const key = head.split(';')[0];
  return { key, value: line.slice(idx + 1) };
}

/** 解析 .ics 日程为 SheetData */
export function parseIcsToSheet(raw: string): SheetData {
  const lines = unfoldLines(raw);
  const rows: string[][] = [['标题', '开始时间', '结束时间', '地点', '备注']];
  let current: Record<string, string> | null = null;

  for (const line of lines) {
    if (line.trim() === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (line.trim() === 'END:VEVENT') {
      if (current) {
        rows.push([
          unescapeIcsValue(current.SUMMARY || ''),
          formatIcsDate(current.DTSTART || ''),
          formatIcsDate(current.DTEND || ''),
          unescapeIcsValue(current.LOCATION || ''),
          unescapeIcsValue(current.DESCRIPTION || '')
        ]);
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const prop = splitIcsProperty(line);
    if (prop && ['SUMMARY', 'DTSTART', 'DTEND', 'LOCATION', 'DESCRIPTION'].includes(prop.key)) {
      current[prop.key] = (current[prop.key] ? `${current[prop.key]}\n` : '') + prop.value;
    }
  }
  return { name: '日历日程', rows };
}

/** 解析 .vcf 通讯录为 SheetData（支持多号码/邮箱与 QUOTED-PRINTABLE UTF-8） */
export function parseVcfToSheet(raw: string): SheetData {
  const lines = unfoldLines(raw);
  const rows: string[][] = [['姓名', '姓', '名', '电话', '邮箱', '公司', '职位', '备注']];
  let current: Record<string, string[]> | null = null;

  const append = (key: string, value: string) => {
    if (!current) return;
    if (!current[key]) current[key] = [];
    current[key].push(value);
  };

  for (const line of lines) {
    if (line.trim() === 'BEGIN:VCARD') {
      current = {};
      continue;
    }
    if (line.trim() === 'END:VCARD') {
      if (current) {
        const join = (key: string, sep = '; ') => (current![key] || []).join(sep);
        const fn = decodeQuotedPrintableUtf8(join('FN'));
        const nParts = decodeQuotedPrintableUtf8(join('N')).split(';');
        rows.push([
          fn || [nParts[1], nParts[0]].filter(Boolean).join(' '),
          nParts[0] || '',
          nParts[1] || '',
          join('TEL', '\n'),
          join('EMAIL', '\n'),
          decodeQuotedPrintableUtf8(join('ORG')),
          decodeQuotedPrintableUtf8(join('TITLE')),
          decodeQuotedPrintableUtf8(join('NOTE', '\n'))
        ]);
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const prop = splitIcsProperty(line);
    if (!prop) continue;
    if (['FN', 'N', 'TEL', 'EMAIL', 'ORG', 'TITLE', 'NOTE'].includes(prop.key)) {
      append(prop.key, decodeQuotedPrintableUtf8(prop.value));
    }
  }
  return { name: '通讯录', rows };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class OutlinePimConverter {
  /** 转换 .opml / .ics / .vcf */
  async convert(
    inputPath: string,
    source: 'opml' | 'ics' | 'vcf' | 'md',
    target: string,
    options: ConversionOptions
  ): Promise<Buffer | PdfHtmlOutput> {
    if (source === 'md' && target === 'opml') {
      return Buffer.from(markdownToOpml(readTextWithEncoding(inputPath)), 'utf-8');
    }
    if (source === 'opml') {
      const raw = readTextWithEncoding(inputPath);
      const nodes = parseOpml(raw);
      if (nodes.length === 0) throw new Error('OPML 中没有解析到大纲节点');
      if (target === 'md') {
        return Buffer.from(opmlToMarkdown(nodes, options.opmlStyle || 'list'), 'utf-8');
      }
      const htmlBody = `<pre class="opml-outline">${escapeHtml(opmlToMarkdown(nodes, options.opmlStyle || 'list'))}</pre>`;
      switch (target) {
        case 'html': return Buffer.from(htmlBody, 'utf-8');
        case 'txt': return Buffer.from(opmlToMarkdown(nodes, 'list'), 'utf-8');
        case 'docx': return await new HTMLConverter().toDOCX(htmlBody, options);
        case 'pdf': return { kind: 'pdf-html', html: buildPdfHtml(htmlBody, options), options };
        default: throw new Error(`暂不支持将 OPML 转换为 ${target}`);
      }
    }
    if (source === 'ics' || source === 'vcf') {
      const raw = readTextWithEncoding(inputPath);
      const sheet = source === 'ics' ? parseIcsToSheet(raw) : parseVcfToSheet(raw);
      return await new SpreadsheetConverter().writeSheets([sheet], target, options);
    }
    throw new Error(`暂不支持格式：${source} → ${target}`);
  }
}
