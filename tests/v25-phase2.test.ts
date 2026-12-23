import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileConverter } from '../src/converter';
import { exportEditedContent, tempExtensionFor } from '../src/main/edit-service';

describe('v2.5 阶段 2：轻量编辑重导出服务', () => {
  test('按源文件格式推导临时扩展名', () => {
    expect(tempExtensionFor('a.md')).toBe('.md');
    expect(tempExtensionFor('a.markdown')).toBe('.md');
    expect(tempExtensionFor('a.html')).toBe('.html');
    expect(tempExtensionFor('a.txt')).toBe('.txt');
    expect(tempExtensionFor('a.csv')).toBe('.txt');
  });

  test('编辑后的 Markdown 可重导出为合法 DOCX 与 HTML', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-edit-exp-'));
    const source = path.join(dir, 'note.md');
    fs.writeFileSync(source, '# 原文', 'utf-8');
    const converter = new FileConverter();
    const edited = '# 编辑后标题\n\n这是重新导出的正文。';
    try {
      const docxOut = path.join(dir, 'edited.docx');
      const r1 = await exportEditedContent(
        { sourcePath: source, content: edited, targetFormat: 'docx', outputPath: docxOut },
        (inputPath, options) => converter.convert(inputPath, options)
      );
      expect(r1.success).toBe(true);
      expect(fs.existsSync(docxOut)).toBe(true);
      expect(fs.readFileSync(docxOut).subarray(0, 2).toString()).toBe('PK');

      const htmlOut = path.join(dir, 'edited.html');
      const r2 = await exportEditedContent(
        { sourcePath: source, content: edited, targetFormat: 'html', outputPath: htmlOut },
        (inputPath, options) => converter.convert(inputPath, options)
      );
      expect(r2.success).toBe(true);
      const html = fs.readFileSync(htmlOut, 'utf-8');
      expect(html).toContain('编辑后标题');
      expect(html).toContain('这是重新导出的正文');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('编辑后的内容可重导出为 PDF（注入 HTML→PDF 渲染器）并清理临时文件', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-edit-pdf-'));
    const source = path.join(dir, 'note.txt');
    fs.writeFileSync(source, '原文', 'utf-8');
    const received: string[] = [];
    const fakePdfRenderer = async (html: string): Promise<Buffer> => {
      received.push(html);
      return Buffer.from('%PDF-1.4\n%%EOF');
    };
    const converter = new FileConverter(fakePdfRenderer);
    try {
      const pdfOut = path.join(dir, 'edited.pdf');
      const res = await exportEditedContent(
        { sourcePath: source, content: '新的 PDF 正文内容', targetFormat: 'pdf', outputPath: pdfOut },
        (inputPath, options) => converter.convert(inputPath, options)
      );
      expect(res.success).toBe(true);
      expect(fs.readFileSync(pdfOut, 'utf-8').startsWith('%PDF-1.4')).toBe(true);
      expect(received.length).toBe(1);
      expect(received[0]).toContain('新的 PDF 正文内容');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
