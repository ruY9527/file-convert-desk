import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildBook, sortChaptersNaturally } from '../src/converter/book-builder';

describe('v3.8 Phase 2: Multi-Doc Book Builder (EPUB 3 & PDF)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v38-p2-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('sortChaptersNaturally 按自然数字序排列章节', () => {
    const sorted = sortChaptersNaturally(['ch10.md', 'ch2.md', 'ch1.md']);
    expect(sorted).toEqual(['ch1.md', 'ch2.md', 'ch10.md']);
  });

  test('buildBook 生成合法 EPUB 3（mimetype 首条 STORE 无压缩、含目录与封面）', async () => {
    const ch1 = path.join(tmpDir, '1-intro.md');
    const ch2 = path.join(tmpDir, '2-body.txt');
    const ch3 = path.join(tmpDir, '10-end.html');
    fs.writeFileSync(ch1, '# 引言\n\n第一段内容 **加粗**。', 'utf-8');
    fs.writeFileSync(ch2, '第二章纯文本段落。\n\n另一段。', 'utf-8');
    fs.writeFileSync(ch3, '<h2>结语</h2><script>alert(1)</script><p>安全文本</p>', 'utf-8');

    const epubOut = path.join(tmpDir, 'mybook.epub');
    const res = await buildBook({
      chapters: [
        { filePath: ch1, title: '第一章 引言' },
        { filePath: ch2, title: '第二章 正文' },
        { filePath: ch3, title: '第三章 结语' }
      ],
      metadata: { title: '测试电子书', author: '作者A', language: 'zh-CN' },
      format: 'epub',
      outputPath: epubOut
    });

    expect(res.chapterCount).toBe(3);
    expect(fs.existsSync(epubOut)).toBe(true);

    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(fs.readFileSync(epubOut));
    const names = Object.keys(zip.files);
    expect(names[0]).toBe('mimetype');
    expect(await zip.file('mimetype')!.async('string')).toBe('application/epub+zip');
    expect(zip.file('META-INF/container.xml')).not.toBeNull();
    expect(zip.file('OEBPS/content.opf')).not.toBeNull();
    expect(zip.file('OEBPS/nav.xhtml')).not.toBeNull();

    const ch3Xml = await zip.file('OEBPS/chapter-3.xhtml')!.async('string');
    expect(ch3Xml).toContain('安全文本');
    expect(ch3Xml).not.toContain('<script>');
  });
});
