import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  addWatermark, getPdfMetadata, mergePdfs, parsePageRanges,
  readOutlineChapters, sanitizeOutlineFilename, splitPdf, splitPdfByOutline,
  stripPdfMetadata, updatePdfMetadata
} from '../src/converter/pdf-tools';

jest.mock('pdfjs-dist', () => ({ getDocument: jest.fn() }));

async function createPdf(filePath: string, pageCount: number): Promise<void> {
  const doc = await PDFDocument.create();
  doc.setTitle('示例标题');
  doc.setAuthor('张三');
  doc.setSubject('测试主题');
  doc.setKeywords(['alpha', 'beta']);
  doc.setCreator('file-convert-desk');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([300, 400]);
    page.drawText(`Page ${i + 1}`, { x: 20, y: 350, size: 14, font });
  }
  fs.writeFileSync(filePath, await doc.save());
}

describe('阶段 3：PDF 元数据与书签工具', () => {
  let tmp: string;
  let source: string;

  beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-pdftools-'));
    source = path.join(tmp, 'source.pdf');
    await createPdf(source, 4);
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  test('页码范围解析支持区间、单页、去重与错误提示', () => {
    expect(parsePageRanges('', 4)).toEqual([1, 2, 3, 4]);
    expect(parsePageRanges('1-3, 2, 4', 4)).toEqual([1, 2, 3, 4]);
    expect(parsePageRanges('3, 1', 4)).toEqual([1, 3]);
    expect(() => parsePageRanges('1-9', 4)).toThrow(/超出/);
    expect(() => parsePageRanges('3-1', 4)).toThrow(/颠倒/);
    expect(() => parsePageRanges('abc', 4)).toThrow(/无法识别/);
  });

  test('读取 / 更新 / 隐私清空元数据', async () => {
    const meta = await getPdfMetadata(source);
    expect(meta.title).toBe('示例标题');
    expect(meta.author).toBe('张三');
    expect(meta.keywords).toEqual(['alpha', 'beta']);

    const updated = path.join(tmp, 'updated.pdf');
    await updatePdfMetadata(source, updated, { title: '新标题' });
    expect((await getPdfMetadata(updated)).title).toBe('新标题');
    expect((await getPdfMetadata(updated)).author).toBe('张三');

    const cleaned = path.join(tmp, 'clean.pdf');
    await stripPdfMetadata(source, cleaned);
    const stripped = await getPdfMetadata(cleaned);
    expect(stripped.title).toBeUndefined();
    expect(stripped.author).toBeUndefined();
    expect(stripped.subject).toBeUndefined();
    expect(stripped.keywords).toBeUndefined();
    expect(stripped.creator).toBeUndefined();
    expect(fs.readFileSync(cleaned).subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('文件名安全清洗移除非法字符并截断过长标题', () => {
    expect(sanitizeOutlineFilename('01/第一章:简介?', 2)).toBe('02-01-第一章-简介-.pdf');
    expect(sanitizeOutlineFilename('a'.repeat(100), 1).length).toBeLessThanOrEqual(70);
    expect(sanitizeOutlineFilename('', 3)).toBe('03-未命名章节.pdf');
  });

  test('合并与拆分保持合法 PDF 文件头与页数', async () => {
    const second = path.join(tmp, 'second.pdf');
    await createPdf(second, 2);
    const merged = path.join(tmp, 'merged.pdf');
    await mergePdfs([source, second], merged);
    expect((await PDFDocument.load(fs.readFileSync(merged))).getPageCount()).toBe(6);

    const extracted = path.join(tmp, 'extracted.pdf');
    await splitPdf(source, '2-3', path.dirname(extracted), 'extract-single');
    expect(fs.readFileSync(path.join(tmp, 'source-pages.pdf')).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await PDFDocument.load(fs.readFileSync(path.join(tmp, 'source-pages.pdf')))).getPageCount()).toBe(2);

    const multi = await splitPdf(source, '1, 3-4', path.join(tmp, 'multi'), 'split-multiple');
    expect(multi.length).toBe(2);
    expect(multi.every(p => fs.readFileSync(p).subarray(0, 5).toString() === '%PDF-')).toBe(true);
  });

  test('添加水印输出合法 PDF（标准字体退化路径）', async () => {
    const out = path.join(tmp, 'watermarked.pdf');
    await addWatermark(source, out, { text: 'CONFIDENTIAL', layout: 'center' });
    const pdf = await PDFDocument.load(fs.readFileSync(out));
    expect(pdf.getPageCount()).toBe(4);
    expect(fs.readFileSync(out).subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('按一级书签拆分：解析 startPage/endPage 并生成命名合法的分章 PDF', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfjs = require('pdfjs-dist') as { getDocument: jest.Mock };
    pdfjs.getDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 4,
        getOutline: async () => [
          { title: '第一章:开端', dest: [{ page: 0 }] },
          { title: '第二章/发展', dest: [{ page: 2 }] }
        ],
        getDestination: async (dest: { page: number }[]) => [dest[0]],
        getPageIndex: async (ref: { page: number }) => ref.page,
        destroy: async () => {}
      })
    });

    const { chapters } = await readOutlineChapters(source);
    expect(chapters).toEqual([
      { title: '第一章:开端', startPage: 0, endPage: 1 },
      { title: '第二章/发展', startPage: 2, endPage: 3 }
    ]);

    const outDir = path.join(tmp, 'chapters');
    const outputs = await splitPdfByOutline(source, outDir);
    expect(outputs).toHaveLength(2);
    expect(path.basename(outputs[0])).toBe('01-第一章-开端.pdf');
    expect(path.basename(outputs[1])).toBe('02-第二章-发展.pdf');
    expect((await PDFDocument.load(fs.readFileSync(outputs[0]))).getPageCount()).toBe(2);
    expect((await PDFDocument.load(fs.readFileSync(outputs[1]))).getPageCount()).toBe(2);
  });

  test('无书签时给出友好引导而非崩溃', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfjs = require('pdfjs-dist') as { getDocument: jest.Mock };
    pdfjs.getDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 4,
        getOutline: async () => null,
        destroy: async () => {}
      })
    });
    await expect(splitPdfByOutline(source, path.join(tmp, 'empty'))).rejects.toThrow(/没有可解析的书签/);
  });
});
