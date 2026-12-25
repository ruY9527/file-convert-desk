/**
 * v3.5 阶段 1：PDF 书签/目录引擎（纯 pdf-lib 低层 API 读写，零新增依赖）。
 * 安全与正确性铁律：
 * - 书签标题统一使用 PDF 标准 UTF-16BE BOM（0xFE 0xFF）十六进制文本串，确保中/日/繁零乱码；
 * - 写入前强制校验 1 <= page <= pageCount、层级不超过 3 级、标题非空；
 * - Markdown 目录互导仅识别 `- 标题 :: 页码` 固定语法，不做任何脚本/表达式解析。
 */
import * as fs from 'fs';
import * as path from 'path';
import type { PDFDocument, PDFRef } from 'pdf-lib';
import { loadPdfJs } from './dynamic-import';
import { PdfPasswordError, classifyPdfPasswordError } from './pdf-password';
import { UserFacingError } from './errors';

export const MAX_BOOKMARK_DEPTH = 3;
export const MAX_BOOKMARK_NODES = 500;
const MAX_TITLE_LENGTH = 200;

export interface PdfBookmarkNode {
  title: string;
  /** 1-based 页码，写入前强制校验 1 <= page <= pageCount */
  page: number;
  children?: PdfBookmarkNode[];
}

/** 将任意文本编码为 PDF 十六进制文本串内容：BOM(FEFF) + UTF-16BE 大写十六进制 */
export function encodePdfTextHex(text: string): string {
  const buf = Buffer.from(text, 'utf16le');
  // Node 的 utf16le 为小端，逐 16 位交换为 UTF-16BE
  for (let i = 0; i + 1 < buf.length; i += 2) {
    const lo = buf[i];
    buf[i] = buf[i + 1];
    buf[i + 1] = lo;
  }
  return `FEFF${buf.toString('hex').toUpperCase()}`;
}

function trimTitle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH);
}

/**
 * 递归校验并规范化书签树：标题非空、页码在 1..pageCount、层级 ≤ 3、节点总数 ≤ 500。
 * 非法输入抛 UserFacingError，绝不静默生成损坏的 /Outlines。
 */
export function normalizeBookmarkNodes(input: unknown, pageCount: number): PdfBookmarkNode[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new UserFacingError('PDF 没有可写入书签的页面');
  }
  if (!Array.isArray(input)) throw new UserFacingError('书签数据格式不正确');
  let total = 0;

  const visit = (rawList: unknown[], depth: number): PdfBookmarkNode[] => {
    if (depth > MAX_BOOKMARK_DEPTH) {
      throw new UserFacingError(`书签层级最多支持 ${MAX_BOOKMARK_DEPTH} 级`);
    }
    const result: PdfBookmarkNode[] = [];
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const src = raw as Record<string, unknown>;
      const title = trimTitle(src.title);
      if (!title) throw new UserFacingError('书签标题不能为空');
      const page = typeof src.page === 'string' ? Number(src.page.trim()) : Number(src.page);
      if (!Number.isInteger(page) || page < 1 || page > pageCount) {
        throw new UserFacingError(`书签「${title}」页码 ${String(src.page)} 超出 1-${pageCount}`);
      }
      total += 1;
      if (total > MAX_BOOKMARK_NODES) {
        throw new UserFacingError(`书签数量最多支持 ${MAX_BOOKMARK_NODES} 个`);
      }
      const node: PdfBookmarkNode = { title, page };
      if (Array.isArray(src.children) && src.children.length > 0) {
        const children = visit(src.children, depth + 1);
        if (children.length > 0) node.children = children;
      }
      result.push(node);
    }
    return result;
  };

  return visit(input, 1);
}

/**
 * 向 pdf-lib 文档写入标准 /Outlines 书签树。
 * 子节点先分配 ref 并注册字典，父节点再汇总 /First /Last /Count，保证引用完整可被阅读器解析。
 */
export async function applyPdfBookmarks(doc: PDFDocument, rawNodes: PdfBookmarkNode[]): Promise<void> {
  const nodes = normalizeBookmarkNodes(rawNodes, doc.getPageCount());
  const { PDFName, PDFHexString, PDFNumber } = await import('pdf-lib');
  const context = doc.context;
  const pageRefs: PDFRef[] = doc.getPages().map(page => page.ref);
  if (nodes.length === 0) {
    // 空书签列表视为清除 /Outlines
    doc.catalog.delete(PDFName.of('Outlines'));
    return;
  }

  const rootRef = context.nextRef();

  interface BuiltLevel { first: PDFRef; last: PDFRef; count: number }
  const buildLevel = (list: PdfBookmarkNode[], parentRef: PDFRef): BuiltLevel => {
    const entries = list.map(node => ({ node, ref: context.nextRef() }));
    let descendantCount = 0;
    entries.forEach((entry, index) => {
      const childNodes = entry.node.children || [];
      let childFirst: PDFRef | null = null;
      let childLast: PDFRef | null = null;
      let childCount = 0;
      if (childNodes.length > 0) {
        const built = buildLevel(childNodes, entry.ref);
        childFirst = built.first;
        childLast = built.last;
        childCount = built.count;
        descendantCount += built.count;
      }
      // pdf-lib 低层 obj() 的 Literal 类型无法直接表达混合 PDFObject，这里显式放宽
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const dict: Record<string, any> = {
        Title: PDFHexString.of(encodePdfTextHex(entry.node.title)),
        Parent: parentRef,
        Dest: context.obj([pageRefs[entry.node.page - 1], PDFName.of('Fit')])
      };
      if (index > 0) dict.Prev = entries[index - 1].ref;
      if (index < entries.length - 1) dict.Next = entries[index + 1].ref;
      if (childFirst && childLast) {
        dict.First = childFirst;
        dict.Last = childLast;
        dict.Count = PDFNumber.of(childCount);
      }
      context.assign(entry.ref, context.obj(dict));
    });
    return {
      first: entries[0].ref,
      last: entries[entries.length - 1].ref,
      count: entries.length + descendantCount
    };
  };

  const built = buildLevel(nodes, rootRef);
  context.assign(rootRef, context.obj({
    Type: PDFName.of('Outlines'),
    First: built.first,
    Last: built.last,
    // 根 /Count = 展开可见的条目总数（含各级子书签）
    Count: PDFNumber.of(built.count)
  }));
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
}

async function loadPdfForEdit(filePath: string): Promise<PDFDocument> {
  if (!fs.existsSync(filePath)) throw new UserFacingError(`找不到文件：${filePath}`);
  const { PDFDocument } = await import('pdf-lib');
  try {
    return await PDFDocument.load(fs.readFileSync(filePath));
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/encrypt|password/i.test(message)) {
      throw new UserFacingError('这个 PDF 有密码保护，暂不支持直接写入书签');
    }
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
}

/** 写入书签并另存为新 PDF；绝不覆盖源文件（除非用户显式指定相同输出路径） */
export async function writePdfBookmarks(
  inputPath: string,
  outputPath: string,
  nodes: PdfBookmarkNode[]
): Promise<string> {
  if (!outputPath || !outputPath.trim()) throw new UserFacingError('缺少输出路径');
  const doc = await loadPdfForEdit(inputPath);
  await applyPdfBookmarks(doc, nodes);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  // 禁用对象流，保持传统可读交叉引用，便于阅读器兼容与字节级校验
  fs.writeFileSync(outputPath, await doc.save({ useObjectStreams: false }));
  return outputPath;
}

interface PdfJsOutlineItem {
  title?: string;
  dest?: string | unknown[] | null;
  items?: PdfJsOutlineItem[];
}

/** 通过 pdfjs-dist getOutline() 读取书签树（1-based 页码），供编辑器回显与测试验证 */
export async function readPdfBookmarks(
  filePath: string,
  password?: string
): Promise<{ numPages: number; bookmarks: PdfBookmarkNode[] }> {
  if (!fs.existsSync(filePath)) throw new UserFacingError(`找不到文件：${filePath}`);
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdfjsLib = await loadPdfJs();
  let pdf: any;
  try {
    pdf = await pdfjsLib.getDocument({ data, password }).promise;
  } catch (error) {
    const code = classifyPdfPasswordError(error);
    if (code) throw new PdfPasswordError(code);
    throw new UserFacingError('文件打不开，可能不是有效的 PDF 或已损坏');
  }
  try {
    const numPages: number = pdf.numPages;
    const raw = await pdf.getOutline();
    const list = Array.isArray(raw) ? raw as PdfJsOutlineItem[] : [];

    const resolvePage = async (item: PdfJsOutlineItem): Promise<number | null> => {
      try {
        if (!item || !item.dest) return null;
        const dest = Array.isArray(item.dest)
          ? item.dest
          : await pdf.getDestination(item.dest as string);
        if (!dest || !dest[0]) return null;
        const pageIndex: number = await pdf.getPageIndex(dest[0]);
        if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= numPages) return null;
        return pageIndex + 1;
      } catch {
        return null;
      }
    };

    const convert = async (items: PdfJsOutlineItem[], depth: number): Promise<PdfBookmarkNode[]> => {
      if (depth > MAX_BOOKMARK_DEPTH) return [];
      const out: PdfBookmarkNode[] = [];
      for (const item of items) {
        const title = trimTitle(item?.title);
        const page = await resolvePage(item);
        if (!title || page === null) continue;
        const node: PdfBookmarkNode = { title, page };
        if (Array.isArray(item.items) && item.items.length > 0 && depth < MAX_BOOKMARK_DEPTH) {
          const children = await convert(item.items, depth + 1);
          if (children.length > 0) node.children = children;
        }
        out.push(node);
        if (out.length >= MAX_BOOKMARK_NODES) break;
      }
      return out;
    };

    return { numPages, bookmarks: await convert(list, 1) };
  } finally {
    await pdf.destroy();
  }
}

/** 解析 Markdown 目录：`- 第一章 :: 1`（每 2 个空格缩进一级，最多 3 级） */
export function markdownToBookmarks(markdown: string): PdfBookmarkNode[] {
  const root: PdfBookmarkNode[] = [];
  const stack: { depth: number; node: PdfBookmarkNode }[] = [];
  const lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n');
  for (const rawLine of lines) {
    const match = rawLine.match(/^([ \t]*)[-*+]\s+(.+?)\s*::\s*(\d+)\s*$/);
    if (!match) continue;
    const indent = match[1].replace(/\t/g, '  ').length;
    const title = trimTitle(match[2]);
    const page = Number(match[3]);
    if (!title || !Number.isInteger(page) || page < 1) continue;
    const depth = Math.min(Math.floor(indent / 2), MAX_BOOKMARK_DEPTH - 1);
    if (indent >= 2 * MAX_BOOKMARK_DEPTH) {
      throw new UserFacingError(`Markdown 目录层级最多支持 ${MAX_BOOKMARK_DEPTH} 级`);
    }
    while (stack.length > 0 && stack[stack.length - 1].depth >= depth) stack.pop();
    const node: PdfBookmarkNode = { title, page };
    if (stack.length === 0) root.push(node);
    else {
      const parent = stack[stack.length - 1].node;
      parent.children = [...(parent.children || []), node];
    }
    stack.push({ depth, node });
  }
  return root;
}

/** 导出 Markdown 目录：`- 第一章 :: 1`，嵌套每级缩进 2 个空格 */
export function bookmarksToMarkdown(nodes: PdfBookmarkNode[]): string {
  const lines: string[] = [];
  const visit = (list: PdfBookmarkNode[], depth: number) => {
    for (const node of list) {
      lines.push(`${'  '.repeat(depth)}- ${trimTitle(node.title)} :: ${node.page}`);
      if (node.children && node.children.length > 0) visit(node.children, depth + 1);
    }
  };
  visit(Array.isArray(nodes) ? nodes : [], 0);
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}
