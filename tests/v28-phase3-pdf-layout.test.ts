import {
  PdfTextItem, detectTwoColumnSplit, orderTwoColumnItems,
  reconstructTableBlocks, buildPdfLayoutBlocks, blocksToText
} from '../src/converter/pdf-layout';

const item = (str: string, x: number, y: number, height = 12): PdfTextItem => ({ str, x, y, height });
const cell = (str: string, x: number): PdfTextItem => ({ str, x, y: 0, height: 12 });

/** 构造双栏页面：通栏标题 + 左栏 10 行 + 右栏 10 行 + 通栏页脚 */
function twoColumnPage(): PdfTextItem[] {
  const items: PdfTextItem[] = [item('论文大标题', 200, 780, 22)];
  for (let i = 0; i < 10; i += 1) {
    items.push(item(`左栏内容${i}`, 40, 720 - i * 55, 12));
    items.push(item(`右栏内容${i}`, 320, 720 - i * 55, 12));
  }
  items.push(item('页脚版权信息', 240, 40, 10));
  return items;
}

/** 构造单栏正文页面 */
function singleColumnPage(): PdfTextItem[] {
  return Array.from({ length: 16 }, (_, i) => item(`单栏正文第${i}行内容较长足以占满整行`, 40, 760 - i * 40, 12));
}

describe('PDF 双栏检测与阅读顺序', () => {
  const pageWidth = 600;

  test('明显空白沟槽 + 左右各 >=20% 文本判定为双栏', () => {
    const split = detectTwoColumnSplit(twoColumnPage(), pageWidth);
    expect(split).not.toBeNull();
    expect(split!).toBeGreaterThan(250);
    expect(split!).toBeLessThan(350);
  });

  test('单栏文档严格回退（splitX 为 null）', () => {
    expect(detectTwoColumnSplit(singleColumnPage(), pageWidth)).toBeNull();
  });

  test('左右文本不均衡（一侧 <20%）时回退单栏', () => {
    const items: PdfTextItem[] = [item('通栏标题', 200, 800, 20)];
    for (let i = 0; i < 20; i += 1) items.push(item(`左侧${i}`, 40, 740 - i * 30, 12));
    items.push(item('右侧1', 340, 700, 12));
    expect(detectTwoColumnSplit(items, pageWidth)).toBeNull();
  });

  test('阅读顺序为「通栏标题 → 左栏 → 右栏 → 通栏页脚」', () => {
    const items = twoColumnPage();
    const split = detectTwoColumnSplit(items, pageWidth)!;
    const ordered = orderTwoColumnItems(items, pageWidth, split);
    const text = ordered.map(i => i.str).join(' ');
    expect(text.indexOf('论文大标题')).toBeLessThan(text.indexOf('左栏内容0'));
    expect(text.indexOf('左栏内容9')).toBeLessThan(text.indexOf('右栏内容0'));
    expect(text.indexOf('右栏内容9')).toBeLessThan(text.indexOf('页脚版权信息'));
  });

  test('buildPdfLayoutBlocks 对双栏输出正确顺序，对单栏与原逻辑一致', () => {
    const two = blocksToText(buildPdfLayoutBlocks(twoColumnPage(), pageWidth));
    expect(two.indexOf('论文大标题')).toBeLessThan(two.indexOf('左栏内容0'));
    expect(two.indexOf('左栏内容9')).toBeLessThan(two.indexOf('右栏内容0'));
    expect(two.indexOf('右栏内容9')).toBeLessThan(two.indexOf('页脚版权信息'));

    const single = blocksToText(buildPdfLayoutBlocks(singleColumnPage(), pageWidth));
    expect(single).toContain('单栏正文第0行');
    expect(single.indexOf('单栏正文第0行')).toBeLessThan(single.indexOf('单栏正文第15行'));
  });
});

describe('启发式表格重建', () => {
  test('连续 >=3 行对齐到 >=2 稳定列槽时输出 TableBlock', () => {
    const lines = [
      { y: 700, items: [cell('姓名', 40), cell('年龄', 200), cell('城市', 360)] },
      { y: 670, items: [cell('张三', 40), cell('28', 200), cell('北京', 360)] },
      { y: 640, items: [cell('李四', 40), cell('35', 200), cell('上海', 360)] },
      { y: 610, items: [cell('王五', 40), cell('41', 200), cell('深圳', 360)] }
    ];
    const blocks = reconstructTableBlocks(lines, 12);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].table).toBeDefined();
    expect(blocks[0].table!.rows).toEqual([
      ['姓名', '年龄', '城市'],
      ['张三', '28', '北京'],
      ['李四', '35', '上海'],
      ['王五', '41', '深圳']
    ]);
  });

  test('普通正文行（<3 行或列槽不稳定）不强行切分为表格', () => {
    const prose = [
      { y: 700, items: [cell('这是一段普通正文', 40), cell('词的间距很小', 100)] },
      { y: 670, items: [cell('第二行同样是普通正文', 40), cell('词语挨得很近', 110)] }
    ];
    const blocks = reconstructTableBlocks(prose, 12);
    expect(blocks.every(block => !block.table)).toBe(true);
  });

  test('两行候选（不足 3 行）保持普通段落', () => {
    const lines = [
      { y: 700, items: [cell('A', 40), cell('B', 200)] },
      { y: 670, items: [cell('C', 40), cell('D', 200)] }
    ];
    const blocks = reconstructTableBlocks(lines, 12);
    expect(blocks.every(block => !block.table)).toBe(true);
  });
});
