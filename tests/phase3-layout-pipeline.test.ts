import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import { sanitizeCustomCss, buildPdfHtml } from '../src/converter/pdf-styles';
import { buildPrintHeaderFooter, escapeHtmlForPrint, MIN_HEADER_FOOTER_MARGIN } from '../src/converter/print-header-footer';
import {
  docxBodyParagraphStyle, docxNonBodyParagraphStyle, docxRunStyle, normalizeDocxStyle
} from '../src/converter/docx-style';
import { MarkdownConverter } from '../src/converter/markdown-converter';
import { mergeOutputsToSinglePdf, packOutputsToZip } from '../src/main/post-process';
import { runPdfPipeline } from '../src/main/pdf-pipeline';

async function makePdf(filePath: string, text: string): Promise<void> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]).drawText(text, { x: 20, y: 250, size: 12 });
  fs.writeFileSync(filePath, await doc.save());
}

describe('v2.2 阶段 3：打印级排版与串联流水线', () => {
  test('自定义 CSS 清洗移除外部网络引用与闭合注入', () => {
    const css = '@import url("https://evil.com/a.css"); body { color: red; background: url(https://cdn.example.com/x.png); } </style><script>alert(1)</script>';
    const safe = sanitizeCustomCss(css);
    expect(safe).not.toMatch(/@import/i);
    expect(safe).not.toMatch(/https:\/\//i);
    expect(safe).not.toMatch(/<\/style/i);
    expect(safe).toContain('color: red');

    const html = buildPdfHtml('<p>正文</p>', { targetFormat: 'pdf', customCss: css });
    expect(html).not.toMatch(/https:\/\//i);
    expect(html).toContain('color: red');
  });

  test('页眉页脚 HTML 转义、占位符替换与最小边距', () => {
    expect(escapeHtmlForPrint('<script>"x"&\'y\'')).toBe('&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;');
    const off = buildPrintHeaderFooter(undefined, { margins: 'narrow' });
    expect(off.displayHeaderFooter).toBe(false);
    expect(off.topMargin).toBe(0.5);

    const on = buildPrintHeaderFooter({
      enabled: true, headerText: '<b>{title}</b>', footerText: '{date}', showPageNumbers: true, hideOnFirstPage: true
    }, { margins: 'narrow', title: '报告<x>', date: new Date(2026, 11, 23) });
    expect(on.displayHeaderFooter).toBe(true);
    expect(on.topMargin).toBeGreaterThanOrEqual(MIN_HEADER_FOOTER_MARGIN);
    expect(on.bottomMargin).toBeGreaterThanOrEqual(MIN_HEADER_FOOTER_MARGIN);
    expect(on.headerTemplate).toContain('&lt;b&gt;报告&lt;x&gt;&lt;/b&gt;');
    expect(on.headerTemplate).not.toContain('<b>');
    expect(on.footerTemplate).toContain('2026-12-23');
    expect(on.footerTemplate).toContain('class="pageNumber"');
    expect(on.footerTemplate).toContain('@page :first');
  });

  test('DOCX 样式归一化与首行缩进仅作用于正文', () => {
    expect(normalizeDocxStyle({ fontSize: 60, lineSpacing: 0.2, firstLineIndentChars: 99 }))
      .toEqual({ fontFamily: '', fontSize: 36, lineSpacing: 1, firstLineIndentChars: 6 });

    const body = docxBodyParagraphStyle({ fontSize: 12, lineSpacing: 1.5, firstLineIndentChars: 2 });
    expect(body.spacing?.line).toBe(360);
    // 2 字符 × 12pt × 20 twips = 480
    expect(body.indent?.firstLine).toBe(480);

    const nonBody = docxNonBodyParagraphStyle({ fontSize: 12, lineSpacing: 1.5, firstLineIndentChars: 2 });
    expect(nonBody.indent).toBeUndefined();
    expect(nonBody.spacing?.line).toBe(360);

    expect(docxRunStyle({ fontFamily: 'SimSun', fontSize: 12 })).toEqual({ font: 'SimSun', size: 24 });
  });

  test('Markdown → DOCX 正文带首行缩进，标题/列表/代码块不带', async () => {
    const md = '# 标题一\n\n这是正文段落内容。\n\n- 列表项\n\n```js\nconst a = 1;\n```\n\n第二段正文。';
    const buf = await new MarkdownConverter().toDOCX(md, {
      targetFormat: 'docx',
      docxStyle: { fontFamily: 'SimSun', fontSize: 12, lineSpacing: 1.5, firstLineIndentChars: 2 }
    });
    const xml = buf.toString('utf-8');
    // docx 生成的是 zip，解压后在 word/document.xml 中校验
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')!.async('string');
    expect(xml.length).toBeGreaterThan(0);
    // 2 字符缩进 twips = 480，出现 2 次（两段正文）
    const indentMatches = docXml.match(/w:firstLine="480"/g) || [];
    expect(indentMatches.length).toBe(2);
    expect(docXml).toContain('SimSun');
    expect(docXml).toContain('w:line="360"');
  });

  test('合并 PDF 与打包 ZIP', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-post-'));
    try {
      const a = path.join(tmp, 'a.pdf');
      const b = path.join(tmp, 'b.pdf');
      await makePdf(a, 'A');
      await makePdf(b, 'B');
      const merged = await mergeOutputsToSinglePdf([a, b]);
      const doc = await PDFDocument.load(fs.readFileSync(merged));
      expect(doc.getPageCount()).toBe(2);
      const zipPath = path.join(tmp, 'out.zip');
      await packOutputsToZip([a, b], zipPath);
      expect(fs.readFileSync(zipPath).subarray(0, 2).toString()).toBe('PK');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('串联流水线执行并清理临时文件', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-pipe-'));
    try {
      const a = path.join(tmp, 'a.pdf');
      const b = path.join(tmp, 'b.pdf');
      await makePdf(a, 'A');
      await makePdf(b, 'B');
      const out = path.join(tmp, 'final.pdf');
      const res = await runPdfPipeline({
        inputPaths: [a, b],
        outputPath: out,
        encryptPassword: 'secret123'
      });
      expect(res.steps).toEqual(['merge', 'encrypt']);
      expect(fs.existsSync(out)).toBe(true);
      // 输出是加密 PDF：无密码打开失败
      const secured = await import('pdf-lib-with-encrypt');
      await expect(secured.PDFDocument.load(fs.readFileSync(out))).rejects.toThrow();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
