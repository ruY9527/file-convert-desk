import { HTMLConverter } from '../src/converter/html-converter';
import { buildPdfBlocks, blocksToText, PdfTextItem } from '../src/converter/pdf-layout';
import { classifyPdfPasswordError } from '../src/converter/pdf-password';
import { escapeTableCell } from '../src/converter/markdown-table';

describe('加密 PDF 错误分类', () => {
  test('需要密码的错误归类为 PASSWORD_REQUIRED', () => {
    expect(classifyPdfPasswordError({ name: 'PasswordException', code: 1, message: 'No password given' }))
      .toBe('PASSWORD_REQUIRED');
  });

  test('密码错误归类为 PASSWORD_INCORRECT', () => {
    expect(classifyPdfPasswordError({ name: 'PasswordException', code: 2, message: 'Invalid password' }))
      .toBe('PASSWORD_INCORRECT');
    expect(classifyPdfPasswordError({ name: 'Error', message: 'Incorrect password' }))
      .toBe('PASSWORD_INCORRECT');
  });

  test('非密码错误返回 null', () => {
    expect(classifyPdfPasswordError(new Error('file not found'))).toBeNull();
    expect(classifyPdfPasswordError(null)).toBeNull();
  });
});

describe('Markdown 表格单元格转义', () => {
  test('竖线被转义，换行被合并为空格', () => {
    expect(escapeTableCell('a|b')).toBe('a\\|b');
    expect(escapeTableCell('line1\nline2')).toBe('line1 line2');
    expect(escapeTableCell(' a\tb ')).toBe('a b');
  });

  test('HTML 转 Markdown 表格不会因竖线错位', async () => {
    const html = `<table>
      <tr><th>名称</th><th>说明</th></tr>
      <tr><td>A|B</td><td>第一行\n第二行</td></tr>
    </table>`;
    const markdown = (await new HTMLConverter().toMarkdown(html)).toString();

    expect(markdown).toContain('A\\|B');
    expect(markdown.split('\n').filter(line => line.startsWith('|') && !line.includes('---'))).toHaveLength(2);
    expect(markdown).not.toContain('第一行\n第二行');
  });
});

describe('PDF 版面结构还原', () => {
  const item = (str: string, x: number, y: number, height: number): PdfTextItem => ({ str, x, y, height });

  test('同一行的片段按 X 坐标合并', () => {
    const blocks = buildPdfBlocks([
      item('世界', 100, 700, 12),
      item('你好', 10, 700, 12)
    ]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].text).toBe('你好世界');
  });

  test('Y 坐标差异产生换行，行距过大产生空行', () => {
    const blocks = buildPdfBlocks([
      item('第一段', 10, 700, 12),
      item('第二段', 10, 660, 12)
    ]);
    expect(blocks).toHaveLength(2);
    expect(blocks[1].blankLinesBefore).toBe(1);
    expect(blocksToText(blocks)).toBe('第一段\n\n第二段');
  });

  test('明显大于正文中位字号的短行推断为 H1/H2/H3', () => {
    const blocks = buildPdfBlocks([
      item('大标题', 10, 900, 24),
      item('中标题', 10, 870, 18),
      item('小标题', 10, 840, 14),
      ...Array.from({ length: 8 }, (_, index) =>
        item(`正文第 ${index + 1} 行，内容较长。`, 10, 800 - index * 20, 12))
    ]);

    expect(blocks.slice(0, 3).map(block => block.level)).toEqual([1, 2, 3]);
    expect(blocks.slice(3).every(block => block.level === 0)).toBe(true);
  });

  test('空输入返回空数组', () => {
    expect(buildPdfBlocks([])).toEqual([]);
  });
});
