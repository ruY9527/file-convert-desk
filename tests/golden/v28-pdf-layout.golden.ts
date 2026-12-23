import { PdfTextItem, buildPdfLayoutBlocks, blocksToText } from '../../src/converter/pdf-layout';

const it = (str: string, x: number, y: number, height = 12): PdfTextItem => ({ str, x, y, height });
const cell = (str: string, x: number): PdfTextItem => ({ str, x, y: 0, height: 12 });

/**
 * 确定性版面样本（纯数据，不依赖外部 PDF 或字体），供回归比对：
 * - 双栏论文页：通栏标题 → 左栏 → 右栏 → 通栏页脚
 * - 单栏正文页：保持原有顺序与空行
 * - 表格页：列对齐重建为 TableBlock
 */
export const TWO_COLUMN_SAMPLE: PdfTextItem[] = [
  it('A Two-Column Paper', 190, 790, 22),
  it('LeftA', 40, 720), it('RightA', 330, 720),
  it('LeftB', 40, 680), it('RightB', 330, 680),
  it('LeftC', 40, 640), it('RightC', 330, 640),
  it('LeftD', 40, 600), it('RightD', 330, 600),
  it('Footer', 270, 30, 10)
];

export const SINGLE_COLUMN_SAMPLE: PdfTextItem[] = [
  it('单栏标题', 40, 780, 20),
  ...Array.from({ length: 10 }, (_, index) => it(`正文行${index}`, 40, 740 - index * 35))
];

export const TABLE_SAMPLE = [
  { y: 700, items: [cell('Name', 40), cell('Score', 220), cell('Grade', 400)] },
  { y: 670, items: [cell('Alice', 40), cell('95', 220), cell('A', 400)] },
  { y: 640, items: [cell('Bob', 40), cell('82', 220), cell('B', 400)] },
  { y: 610, items: [cell('Carol', 40), cell('91', 220), cell('A', 400)] }
];

export function renderTwoColumnText(): string {
  return blocksToText(buildPdfLayoutBlocks(TWO_COLUMN_SAMPLE, 600, 820));
}

export function renderSingleColumnText(): string {
  return blocksToText(buildPdfLayoutBlocks(SINGLE_COLUMN_SAMPLE, 600, 820));
}
