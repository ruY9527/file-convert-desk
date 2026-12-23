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

/** 启发式表格重建结果：统一行列结构的单元格文本 */
export interface TableBlock {
  rows: string[][];
}

/** 带有标题层级、段落空行与可选表格结构的文本块：0 表示正文，1-3 表示 H1-H3 */
export interface PdfTextBlock {
  text: string;
  level: 0 | 1 | 2 | 3;
  /** 与上一块之间的空行数，用于还原段落间隔 */
  blankLinesBefore: number;
  /** v2.8：高置信度表格块，供 MD/HTML/DOCX 渲染为原生表格 */
  table?: TableBlock;
}

const LINE_TOLERANCE = 3;
const BLANK_LINE_RATIO = 1.6;
/** 双栏检测阈值：沟槽宽度 >= 3% 页宽，左右文本各占 >= 20% */
export const TWO_COLUMN_GROOVE_RATIO = 0.03;
export const TWO_COLUMN_SIDE_RATIO = 0.20;
/** 表格列槽聚类容差（pt） */
const COLUMN_SLOT_TOLERANCE = 10;
const TABLE_MIN_ROWS = 3;
const TABLE_MIN_SLOTS = 2;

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

/** 估算文本片段的渲染宽度（CJK ≈ 1em，ASCII ≈ 0.55em） */
function estimateTextWidth(item: PdfTextItem): number {
  let width = 0;
  for (const char of item.str) {
    width += char.charCodeAt(0) > 0x2E80 ? 1 : 0.55;
  }
  return Math.max(width * item.height, item.str.length > 0 ? item.height * 0.35 : 0);
}

function itemCenter(item: PdfTextItem): number {
  return item.x + estimateTextWidth(item) / 2;
}

interface RichLine {
  y: number;
  items: PdfTextItem[];
  /** 按水平空白聚类后的单元格候选 */
  cells: { x: number; text: string }[];
}

/** 将片段按 Y 容差聚类为行，行内按 X 排序 */
function clusterLines(items: PdfTextItem[], tolerance = LINE_TOLERANCE): { y: number; items: PdfTextItem[] }[] {
  const lines: { y: number; items: PdfTextItem[] }[] = [];
  for (const item of items) {
    let line = lines.find(candidate => Math.abs(candidate.y - item.y) <= tolerance);
    if (!line) {
      line = { y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
  }
  lines.sort((a, b) => b.y - a.y);
  lines.forEach(line => line.items.sort((a, b) => a.x - b.x));
  return lines;
}

/** 行内按水平空白间隔切分单元格候选 */
function splitCells(lineItems: PdfTextItem[], medianHeight: number): { x: number; text: string }[] {
  const gapThreshold = Math.max(10, medianHeight * 0.9);
  const cells: { x: number; text: string }[] = [];
  let current: { x: number; parts: string[]; end: number } | null = null;

  for (const item of lineItems) {
    if (current && item.x - current.end > gapThreshold) {
      cells.push({ x: current.x, text: current.parts.join('').trim() });
      current = null;
    }
    if (!current) current = { x: item.x, parts: [], end: item.x };
    current.parts.push(item.str);
    current.end = Math.max(current.end, item.x + estimateTextWidth(item));
  }
  if (current) {
    const text = current.parts.join('').trim();
    if (text) cells.push({ x: current.x, text });
  }
  return cells.filter(cell => cell.text.length > 0);
}

function computeMedianHeight(items: PdfTextItem[]): number {
  const heights = items.map(item => item.height).filter(h => h > 0).sort((a, b) => a - b);
  return heights.length > 0 ? heights[Math.floor(heights.length / 2)] : 12;
}

/**
 * 纯函数：检测双栏页面的分栏中心 splitX。
 * 在页面中部 [35%, 65%] 寻找连续无窄文本覆盖的水平空白沟槽（>= 3% 页宽），
 * 且沟槽左右两侧文本块数量均 >= 20%；否则返回 null（严格回退单栏）。
 */
export function detectTwoColumnSplit(items: PdfTextItem[], pageWidth: number): number | null {
  if (pageWidth <= 0 || items.length < 8) return null;
  const valid = items.filter(item => item.str.trim() && Number.isFinite(item.x) && Number.isFinite(item.y));
  if (valid.length < 8) return null;

  const ys = valid.map(item => item.y);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pageHeight = maxY - minY;
  if (pageHeight <= 0) return null;

  // 过滤顶部/底部 8% 页眉页脚候选
  const body = valid.filter(item =>
    item.y > minY + pageHeight * 0.08 && item.y < maxY - pageHeight * 0.08);
  if (body.length < 8) return null;

  // 仅用非通栏的窄片段构建覆盖直方图，避免通栏标题抹平沟槽
  const narrow = body.filter(item => estimateTextWidth(item) < pageWidth * 0.45);
  if (narrow.length < 8) return null;

  const BINS = 100;
  const coverage = new Int32Array(BINS);
  for (const item of narrow) {
    const width = Math.max(estimateTextWidth(item), item.height * 0.35);
    const start = Math.max(0, Math.floor((item.x / pageWidth) * BINS));
    const end = Math.min(BINS - 1, Math.floor(((item.x + width) / pageWidth) * BINS));
    for (let bin = start; bin <= end; bin += 1) coverage[bin] += 1;
  }

  const minBin = Math.ceil(0.35 * BINS);
  const maxBin = Math.floor(0.65 * BINS);
  let bestStart = -1;
  let bestLen = 0;
  for (let bin = minBin; bin <= maxBin; bin += 1) {
    if (coverage[bin] > 0) continue;
    let len = 0;
    while (bin + len <= maxBin && coverage[bin + len] === 0) len += 1;
    if (len > bestLen) {
      bestLen = len;
      bestStart = bin;
    }
    bin += len - 1;
  }

  const minGrooveBins = Math.ceil(TWO_COLUMN_GROOVE_RATIO * BINS);
  if (bestLen < minGrooveBins || bestStart < 0) return null;
  const splitX = ((bestStart + bestLen / 2) / BINS) * pageWidth;

  const leftCount = narrow.filter(item => itemCenter(item) < splitX).length;
  const rightCount = narrow.filter(item => itemCenter(item) >= splitX).length;
  if (leftCount < narrow.length * TWO_COLUMN_SIDE_RATIO ||
      rightCount < narrow.length * TWO_COLUMN_SIDE_RATIO) return null;
  return splitX;
}

/** 将片段按「通栏标题 / 左栏 / 右栏 / 通栏页脚」分组（先按列分，再各自聚行，避免左右同行合并） */
function partitionTwoColumnLines(
  items: PdfTextItem[],
  pageWidth: number,
  splitX: number
): {
  topFull: { y: number; items: PdfTextItem[] }[];
  left: { y: number; items: PdfTextItem[] }[];
  right: { y: number; items: PdfTextItem[] }[];
  bottomFull: { y: number; items: PdfTextItem[] }[];
} {
  const valid = items.filter(item => item.str.trim());
  const result = {
    topFull: [] as { y: number; items: PdfTextItem[] }[],
    left: [] as { y: number; items: PdfTextItem[] }[],
    right: [] as { y: number; items: PdfTextItem[] }[],
    bottomFull: [] as { y: number; items: PdfTextItem[] }[]
  };
  if (valid.length === 0) return result;

  const ys = valid.map(item => item.y);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const midY = (minY + maxY) / 2;
  const headFootBand = (maxY - minY) * 0.08;
  const fullItems: PdfTextItem[] = [];
  const leftItems: PdfTextItem[] = [];
  const rightItems: PdfTextItem[] = [];

  for (const item of valid) {
    const crosses = item.x < splitX - pageWidth * 0.01 &&
      item.x + estimateTextWidth(item) > splitX + pageWidth * 0.01;
    const inHeadFoot = item.y >= maxY - headFootBand || item.y <= minY + headFootBand;
    if (crosses || (inHeadFoot && estimateTextWidth(item) >= pageWidth * 0.4)) {
      fullItems.push(item);
      continue;
    }
    if (itemCenter(item) < splitX) leftItems.push(item);
    else rightItems.push(item);
  }

  for (const line of clusterLines(fullItems)) {
    (line.y >= midY ? result.topFull : result.bottomFull).push(line);
  }
  result.left = clusterLines(leftItems);
  result.right = clusterLines(rightItems);
  return result;
}

/** 将双栏页面片段按「通栏标题 → 左栏 → 右栏 → 通栏页脚」重排 */
export function orderTwoColumnItems(items: PdfTextItem[], pageWidth: number, splitX: number): PdfTextItem[] {
  const { topFull, left, right, bottomFull } = partitionTwoColumnLines(items, pageWidth, splitX);
  return [...topFull, ...left, ...right, ...bottomFull].flatMap(line => line.items);
}

/** 将 X 起点聚类为稳定列槽（容差 ±10pt），返回升序槽中心 */
function clusterColumnSlots(xs: number[]): number[] {
  const sorted = [...xs].sort((a, b) => a - b);
  const slots: { sum: number; count: number }[] = [];
  for (const x of sorted) {
    const last = slots[slots.length - 1];
    if (last && Math.abs(x - last.sum / last.count) <= COLUMN_SLOT_TOLERANCE) {
      last.sum += x;
      last.count += 1;
    } else {
      slots.push({ sum: x, count: 1 });
    }
  }
  return slots.map(slot => slot.sum / slot.count);
}

/**
 * 纯函数：从按阅读顺序排列的行中识别高置信度表格块。
 * 条件：连续 >= 3 行均 >= 2 单元格，且单元格 X 起点对齐到 >= 2 个在多数行出现的稳定列槽。
 * 置信度不足则保持普通段落，绝不切碎正常正文。
 */
export function reconstructTableBlocks(
  lines: { y: number; items: PdfTextItem[] }[],
  medianHeight: number
): PdfTextBlock[] {
  const rich: RichLine[] = lines.map(line => ({
    y: line.y,
    items: line.items,
    cells: splitCells(line.items, medianHeight)
  }));

  // 判断一行是否具备表格候选特征：>=2 单元格，且相邻单元格间距明显大于字宽
  const isTableCandidate = (line: RichLine) => {
    if (line.cells.length < TABLE_MIN_SLOTS) return false;
    let maxGap = 0;
    for (let i = 1; i < line.cells.length; i += 1) {
      const prev = line.cells[i - 1];
      const gap = line.cells[i].x - (prev.x + estimateTextWidth({ ...line.items[0], str: prev.text, x: prev.x }));
      maxGap = Math.max(maxGap, gap);
    }
    return maxGap >= medianHeight * 1.5;
  };

  const output: PdfTextBlock[] = [];
  let i = 0;
  while (i < rich.length) {
    if (!isTableCandidate(rich[i])) {
      const line = rich[i];
      const text = line.items.map(item => item.str).join('').replace(/\s+/g, ' ').trim();
      if (text) output.push({ text, level: 0, blankLinesBefore: 0 });
      i += 1;
      continue;
    }
    const start = i;
    while (i < rich.length && isTableCandidate(rich[i])) i += 1;
    const run = rich.slice(start, i);

    if (run.length >= TABLE_MIN_ROWS) {
      const allXs = run.flatMap(line => line.cells.map(cell => cell.x));
      const slots = clusterColumnSlots(allXs);
      // 稳定列槽：在 >= 60% 的行中都有单元格对齐
      const required = Math.ceil(run.length * 0.6);
      const stableSlots = slots.filter(slot =>
        run.filter(line => line.cells.some(cell => Math.abs(cell.x - slot) <= COLUMN_SLOT_TOLERANCE)).length >= required
      );
      if (stableSlots.length >= TABLE_MIN_SLOTS) {
        const rows = run.map(line => stableSlots.map(slot => {
          const cell = line.cells.find(c => Math.abs(c.x - slot) <= COLUMN_SLOT_TOLERANCE);
          return cell ? cell.text.replace(/\s+/g, ' ').trim() : '';
        }));
        const header = rows[0] || [];
        output.push({
          text: header.join(' | '),
          level: 0,
          blankLinesBefore: 0,
          table: { rows }
        });
        continue;
      }
    }
    // 置信度不足：按普通正文逐行输出
    for (const line of run) {
      const text = line.items.map(item => item.str).join('').replace(/\s+/g, ' ').trim();
      if (text) output.push({ text, level: 0, blankLinesBefore: 0 });
    }
  }
  return output;
}

/** 由已排序的行生成结构化文本块（含标题层级、段落空行与表格） */
function buildBlocksFromOrderedLines(
  lines: { y: number; items: PdfTextItem[] }[],
  medianHeight: number
): PdfTextBlock[] {
  const blocks: PdfTextBlock[] = [];
  let previousY: number | null = null;

  for (const line of lines) {
    const ordered = [...line.items].sort((a, b) => a.x - b.x);
    const text = ordered.map(item => item.str).join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;

    const blankLinesBefore = previousY === null
      ? 0
      : (previousY - line.y) > medianHeight * BLANK_LINE_RATIO ? 1 : 0;
    const maxHeight = Math.max(...ordered.map(item => item.height));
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

/**
 * 依据 Y 坐标合并同行、依据字号中位数推断标题层级，并还原段落空行。
 * 纯函数，不依赖 pdfjs 或 DOM，便于单元测试。
 */
export function buildPdfBlocks(items: PdfTextItem[]): PdfTextBlock[] {
  const valid = items.filter(item => item.str.length > 0 && Number.isFinite(item.y));
  if (valid.length === 0) return [];
  const medianHeight = computeMedianHeight(valid);
  const lines = clusterLines(valid);
  return buildBlocksFromOrderedLines(lines, medianHeight);
}

/**
 * v2.8 阶段 3：版面感知的完整构建。
 * 先检测双栏并重排阅读顺序，再逐栏做表格重建；未检测到双栏时严格回退单栏排序。
 */
export function buildPdfLayoutBlocks(
  items: PdfTextItem[],
  pageWidth: number,
  _pageHeight?: number
): PdfTextBlock[] {
  const valid = items.filter(item => item.str.length > 0 && Number.isFinite(item.y) && Number.isFinite(item.x));
  if (valid.length === 0) return [];
  const splitX = detectTwoColumnSplit(valid, pageWidth);
  const medianHeight = computeMedianHeight(valid);

  if (splitX === null) {
    return reconstructTableBlocks(clusterLines(valid), medianHeight);
  }

  // 双栏：按通栏/左栏/右栏/页脚分组，分别做表格重建，且栏间保留空行
  const { topFull, left, right, bottomFull } = partitionTwoColumnLines(valid, pageWidth, splitX);
  const groups = [topFull, left, right, bottomFull].filter(group => group.length > 0);
  const blocks: PdfTextBlock[] = [];
  groups.forEach((group, index) => {
    // 通栏标题组按字号推断标题层级；其余栏统一按正文/表格处理，避免栏内行被误判为标题
    const finalized = group === topFull
      ? buildBlocksFromOrderedLines(group, medianHeight)
      : reconstructTableBlocks(group, medianHeight);
    if (index > 0 && finalized.length > 0) finalized[0] = { ...finalized[0], blankLinesBefore: 1 };
    blocks.push(...finalized);
  });
  return blocks;
}

/** 由文本块还原纯文本，保留段落空行 */
export function blocksToText(blocks: PdfTextBlock[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.blankLinesBefore > 0 && lines.length > 0) lines.push('');
    if (block.table) {
      lines.push(block.table.rows.map(row => row.join(' | ')).join('\n'));
    } else {
      lines.push(block.text);
    }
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
