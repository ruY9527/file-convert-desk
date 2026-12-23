import { detectTwoColumnSplit, reconstructTableBlocks, buildPdfLayoutBlocks, blocksToText } from '../../src/converter/pdf-layout';
import {
  TWO_COLUMN_SAMPLE, SINGLE_COLUMN_SAMPLE, TABLE_SAMPLE,
  renderTwoColumnText, renderSingleColumnText
} from './v28-pdf-layout.golden';

describe('v2.8 PDF 版面黄金样本回归', () => {
  test('双栏样本：通栏标题 → 左栏 → 右栏 → 页脚，无退化', () => {
    expect(detectTwoColumnSplit(TWO_COLUMN_SAMPLE, 600)).not.toBeNull();
    const expected = [
      'A Two-Column Paper',
      'LeftA', 'LeftB', 'LeftC', 'LeftD',
      'RightA', 'RightB', 'RightC', 'RightD',
      'Footer'
    ];
    expect(renderTwoColumnText().split('\n').filter(Boolean)).toEqual(expected);
  });

  test('单栏样本：严格回退单栏，顺序与原逻辑一致', () => {
    expect(detectTwoColumnSplit(SINGLE_COLUMN_SAMPLE, 600)).toBeNull();
    const lines = renderSingleColumnText().split('\n').filter(Boolean);
    expect(lines[0]).toBe('单栏标题');
    expect(lines.slice(1)).toEqual(Array.from({ length: 10 }, (_, i) => `正文行${i}`));
  });

  test('表格样本：输出 4 行 × 3 列原生 TableBlock', () => {
    const blocks = reconstructTableBlocks(TABLE_SAMPLE, 12);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].table?.rows).toEqual([
      ['Name', 'Score', 'Grade'],
      ['Alice', '95', 'A'],
      ['Bob', '82', 'B'],
      ['Carol', '91', 'A']
    ]);
    expect(buildPdfLayoutBlocks(TABLE_SAMPLE.flatMap(l => l.items), 600)).toHaveLength(1);
  });
});
