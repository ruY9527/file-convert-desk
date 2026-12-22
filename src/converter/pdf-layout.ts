/** 单个 PDF 文本片段（由 pdfjs 的 transform/height 归一化而来） */
export interface PdfTextItem {
  str: string;
  /** transform[4]：水平位置 */
  x: number;
  /** transform[5]：垂直位置 */
  y: number;
  /** 相对字号 */
  height: number;
}

/** 带有标题层级的文本块：0 表示正文，1-3 表示 H1-H3 */
export interface PdfTextBlock {
  text: string;
  level: 0 | 1 | 2 | 3;
  /** 与上一块之间的空行数，用于还原段落间隔 */
  blankLinesBefore: number;
}

const LINE_TOLERANCE = 3;
const BLANK_LINE_RATIO = 1.6;

/** 把 pdfjs 的 textContent.items 转成归一化片段 */
export function toTextItems(rawItems: any[]): PdfTextItem[] {
  const items: PdfTextItem[] = [];
  for (const item of rawItems as any[]) {
    if (!item || typeof item.str !== 'string' || !Array.isArray(item.transform)) continue;
    const transform = item.transform as number[];
    const height = typeof item.height === 'number' && item.height > 0
      ? item.height
      : Math.abs(transform[3]) || 12;
    items.push({
      str: item.str,
      x: typeof transform[4] === 'number' ? transform[4] : 0,
      y: typeof transform[5] === 'number' ? transform[5] : 0,
      height
    });
  }
  return items;
}

/**
 * 依据 Y 坐标合并同行、依据字号中位数推断标题层级，并还原段落空行。
 * 纯函数，不依赖 pdfjs 或 DOM，便于单元测试。
 */
export function buildPdfBlocks(items: PdfTextItem[]): PdfTextBlock[] {
  const valid = items.filter(item => item.str.length > 0 && Number.isFinite(item.y));
  if (valid.length === 0) return [];

  const heights = valid.map(item => item.height).filter(h => h > 0).sort((a, b) => a - b);
  const medianHeight = heights.length > 0 ? heights[Math.floor(heights.length / 2)] : 12;

  const lines: { y: number; items: PdfTextItem[] }[] = [];
  for (const item of valid) {
    let line = lines.find(candidate => Math.abs(candidate.y - item.y) <= LINE_TOLERANCE);
    if (!line) {
      line = { y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
  }
  // PDF 坐标系 Y 自下而上，按 Y 降序即为阅读顺序
  lines.sort((a, b) => b.y - a.y);

  const blocks: PdfTextBlock[] = [];
  let previousY: number | null = null;

  for (const line of lines) {
    const ordered = [...line.items].sort((a, b) => a.x - b.x);
    const text = ordered.map(item => item.str).join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;

    const maxHeight = Math.max(...ordered.map(item => item.height));
    const blankLinesBefore = previousY === null
      ? 0
      : (previousY - line.y) > medianHeight * BLANK_LINE_RATIO ? 1 : 0;

    let level: 0 | 1 | 2 | 3 = 0;
    if (text.length <= 100) {
      if (maxHeight >= medianHeight * 1.6) level = 1;
      else if (maxHeight >= medianHeight * 1.3) level = 2;
      else if (maxHeight >= medianHeight * 1.12) level = 3;
    }

    blocks.push({ text, level, blankLinesBefore });
    previousY = line.y;
  }

  return blocks;
}

/** 由文本块还原纯文本，保留段落空行 */
export function blocksToText(blocks: PdfTextBlock[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.blankLinesBefore > 0 && lines.length > 0) lines.push('');
    lines.push(block.text);
  }
  return lines.join('\n');
}

/** 兼容旧调用：纯字符串按普通正文处理，保留空行 */
export function textToBlocks(text: string): PdfTextBlock[] {
  return text.split('\n').map(line => ({
    text: line.trim(),
    level: 0 as const,
    blankLinesBefore: 0
  }));
}
