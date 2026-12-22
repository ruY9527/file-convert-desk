import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { readTextWithEncoding } from '../src/converter/text-encoding';
import { sanitizeHtml, isSafeUrl } from '../src/converter/html-sanitize';
import { MarkdownConverter } from '../src/converter/markdown-converter';

const iconv = require('iconv-lite') as { encode(text: string, encoding: string): Buffer };

describe('编码与安全清洗', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-encoding-'));

  afterAll(() => {
    fs.readdirSync(tempDir).forEach(name => fs.unlinkSync(path.join(tempDir, name)));
    fs.rmdirSync(tempDir);
  });

  test('GBK 编码的 TXT 文件读取不乱码', () => {
    const file = path.join(tempDir, 'gbk.txt');
    const content = '中文编码测试：文件转换助手\n第二行内容';
    fs.writeFileSync(file, iconv.encode(content, 'gbk'));

    expect(readTextWithEncoding(file)).toBe(content);
  });

  test('GB18030 编码文件读取不乱码', () => {
    const file = path.join(tempDir, 'gb18030.txt');
    const content = '生僻字测试：𠀀 与 GB18030';
    fs.writeFileSync(file, iconv.encode(content, 'gb18030'));

    expect(readTextWithEncoding(file)).toBe(content);
  });

  test('UTF-8 BOM 文件读取时移除 BOM', () => {
    const file = path.join(tempDir, 'bom.txt');
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from('带 BOM 的中文', 'utf-8')]));

    expect(readTextWithEncoding(file)).toBe('带 BOM 的中文');
  });

  test('清洗 HTML：移除 script、on* 属性和 javascript 链接', () => {
    const dirty = `<div onclick="alert(1)">正文<script>alert('xss')</script><a href="javascript:alert(2)" onmouseover="evil()">链接</a></div>`;
    const clean = sanitizeHtml(dirty);

    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('alert(1)');
    expect(clean).not.toContain('onmouseover');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('正文');
    expect(clean).toContain('链接');
  });

  test('不可信链接协议被拒绝', () => {
    expect(isSafeUrl('https://example.com')).toBe(true);
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('ja\u0000vascript:alert(1)')).toBe(false);
    expect(isSafeUrl('data:text/html,<script>')).toBe(false);
  });

  test('Markdown 转 PDF 打印模板时清理危险内容', async () => {
    const markdown = '# 标题\n\n<script>alert(1)</script>\n\n[危险链接](javascript:alert(2))\n\n正常文本';
    const html = (await new MarkdownConverter().toPDFHtml(markdown)).toString();

    expect(html).toContain('@page');
    expect(html).toContain('正常文本');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('href="javascript:');
  });
});
