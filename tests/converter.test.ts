import * as fs from 'fs';
import * as path from 'path';
import { MarkdownConverter } from '../src/converter/markdown-converter';
import { HTMLConverter } from '../src/converter/html-converter';
import { TextConverter } from '../src/converter/text-converter';

const fixturesDir = path.join(__dirname, 'fixtures');

if (!fs.existsSync(fixturesDir)) {
  fs.mkdirSync(fixturesDir, { recursive: true });
}

describe('文件转换测试', () => {
  const markdownConverter = new MarkdownConverter();
  const htmlConverter = new HTMLConverter();
  const textConverter = new TextConverter();

  describe('Markdown 转换', () => {
    const sampleMarkdown = `# 测试标题

这是一个测试段落。

## 第二章

- 列表项 1
- 列表项 2
- 列表项 3

**粗体文本** 和 *斜体文本*

\`\`\`javascript
const hello = 'world';
console.log(hello);
\`\`\`

[链接文本](https://example.com)
`;

    test('Markdown 转 HTML', async () => {
      const result = await markdownConverter.toHTML(sampleMarkdown);
      const html = result.toString();

      expect(html).toContain('<h1>');
      expect(html).toContain('测试标题');
      expect(html).toContain('<h2>');
      expect(html).toContain('第二章');
      expect(html).toContain('<li>');
      expect(html).toContain('<strong>');
      expect(html).toContain('<em>');
      expect(html).toContain('<code');
      expect(html).toContain('<a href');
    });

    test('Markdown 转 Text', async () => {
      const result = await markdownConverter.toText(sampleMarkdown);
      const text = result.toString();

      expect(text).toContain('测试标题');
      expect(text).toContain('第二章');
      expect(text).toContain('列表项 1');
      expect(text).toContain('粗体文本');
      expect(text).toContain('斜体文本');
      expect(text).not.toContain('#');
      expect(text).not.toContain('**');
    });

    test('Markdown 转 DOCX', async () => {
      const result = await markdownConverter.toDOCX(sampleMarkdown);

      expect(result).toBeInstanceOf(Buffer);
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe('HTML 转换', () => {
    const sampleHTML = `<!DOCTYPE html>
<html>
<head>
  <title>测试页面</title>
</head>
<body>
  <h1>HTML 测试</h1>
  <p>这是一个段落。</p>
  <ul>
    <li>项目 1</li>
    <li>项目 2</li>
  </ul>
  <a href="https://example.com">链接</a>
</body>
</html>`;

    test('HTML 转 Markdown', async () => {
      const result = await htmlConverter.toMarkdown(sampleHTML);
      const markdown = result.toString();

      expect(markdown).toContain('# HTML 测试');
      expect(markdown).toContain('这是一个段落');
      expect(markdown).toContain('项目 1');
      expect(markdown).toContain('项目 2');
      expect(markdown).toContain('[链接](https://example.com)');
    });

    test('HTML 转 Text', async () => {
      const result = await htmlConverter.toText(sampleHTML);
      const text = result.toString();

      expect(text).toContain('HTML 测试');
      expect(text).toContain('这是一个段落');
      expect(text).toContain('项目 1');
      expect(text).toContain('链接');
      expect(text).not.toContain('<h1>');
      expect(text).not.toContain('<p>');
    });

    test('HTML 生成 PDF 打印模板（HTML 由 Electron 渲染为 PDF）', async () => {
      const result = await htmlConverter.toPDFHtml(sampleHTML);

      expect(result).toBeInstanceOf(Buffer);
      expect(result.length).toBeGreaterThan(0);

      const htmlContent = result.toString();
      expect(htmlContent).toContain('@page');
      expect(htmlContent).toContain('A4');
    });
  });

  describe('Text 转换', () => {
    const sampleText = `第一段落的内容。
这是第一段的第二行。

第二段落的内容。

第三段落。

function test() {
  return 'hello';
}
`;

    test('Text 转 HTML', async () => {
      const result = await textConverter.toHTML(sampleText);
      const html = result.toString();

      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('<p>');
      expect(html).toContain('第一段落');
      expect(html).toContain('第二段落');
    });

    test('Text 转 Markdown', async () => {
      const result = await textConverter.toMarkdown(sampleText);
      const markdown = result.toString();

      expect(markdown).toContain('第一段落');
      expect(markdown).toContain('第二段落');
      expect(markdown).toContain('```');
    });

    test('Text 转 DOCX', async () => {
      const result = await textConverter.toDOCX(sampleText);

      expect(result).toBeInstanceOf(Buffer);
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe('文件读取测试', () => {
    const testMarkdownPath = path.join(fixturesDir, 'test.md');
    const testHTMLPath = path.join(fixturesDir, 'test.html');
    const testTextPath = path.join(fixturesDir, 'test.txt');

    beforeAll(() => {
      fs.writeFileSync(testMarkdownPath, '# 测试\n\n这是测试内容。');
      fs.writeFileSync(testHTMLPath, '<html><body><h1>测试</h1></body></html>');
      fs.writeFileSync(testTextPath, '这是纯文本测试。');
    });

    // 测试文件保留，供其他测试使用

    test('读取 Markdown 文件', async () => {
      const content = await markdownConverter.read(testMarkdownPath);
      expect(content).toContain('# 测试');
      expect(content).toContain('这是测试内容');
    });

    test('读取 HTML 文件', async () => {
      const content = await htmlConverter.read(testHTMLPath);
      expect(content).toContain('<h1>测试</h1>');
    });

    test('读取 Text 文件', async () => {
      const content = await textConverter.read(testTextPath);
      expect(content).toBe('这是纯文本测试。');
    });
  });
});
