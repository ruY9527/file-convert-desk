import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument, rgb } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import {
  extractPdfAnnotations,
  filterSafeAnnotationUrl,
  formatAnnotationsCsv,
  formatAnnotationsMarkdown
} from '../src/converter/pdf-annotations';
import { applyBatesNumbering, formatBatesNumber } from '../src/converter/pdf-bates';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  composeIdCardToA4,
  composeReceiptsGridToA4,
  getReceiptGridLayout
} from '../src/converter/pdf-sheet-composer';

async function makePdf(filePath: string, pages: number): Promise<void> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) {
    const p = doc.addPage([300, 400]);
    p.drawRectangle({ x: 20, y: 20, width: 100, height: 60, color: rgb(0.2, 0.4, 0.8) });
  }
  fs.writeFileSync(filePath, await doc.save());
}

function makePng(filePath: string, w: number, h: number): void {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 0, w, h);
  fs.writeFileSync(filePath, canvas.toBuffer('image/png'));
}

describe('v3.8 Phase 1: PDF Annotations, Bates Numbering & Sheet Composer', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v38-p1-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('filterSafeAnnotationUrl 拦截危险协议，formatAnnotationsMarkdown/Csv 输出结构化笔记', async () => {
    expect(filterSafeAnnotationUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(filterSafeAnnotationUrl('mailto:test@example.com')).toBe('mailto:test@example.com');
    expect(filterSafeAnnotationUrl('javascript:alert(1)')).toBeUndefined();
    expect(filterSafeAnnotationUrl('data:text/html,<script>')).toBeUndefined();

    const sample = [
      { page: 1, kind: 'Highlight' as const, subtype: 'Highlight', author: 'Alice', contents: '关键条款' },
      { page: 2, kind: 'Link' as const, subtype: 'Link', contents: '官网', url: 'https://example.com' }
    ];
    const md = formatAnnotationsMarkdown('合同', sample);
    expect(md).toContain('## 第 1 页');
    expect(md).toContain('关键条款');
    expect(md).toContain('https://example.com');

    const csv = formatAnnotationsCsv(sample, true);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Highlight');

    const pdfPath = path.join(tmpDir, 'plain.pdf');
    await makePdf(pdfPath, 2);
    const outMd = path.join(tmpDir, 'notes.md');
    const extracted = await extractPdfAnnotations({ inputPath: pdfPath, outputPath: outMd, format: 'md' });
    expect(extracted.totalPages).toBe(2);
    expect(fs.existsSync(outMd)).toBe(true);
  });

  test('applyBatesNumbering 跨多份 PDF 连续递增编号并输出索引 CSV', async () => {
    expect(formatBatesNumber(7, { prefix: 'HT-', digits: 4, suffix: 'A' })).toBe('HT-0007A');

    const f1 = path.join(tmpDir, 'a.pdf');
    const f2 = path.join(tmpDir, 'b.pdf');
    await makePdf(f1, 2);
    await makePdf(f2, 3);

    const outDir = path.join(tmpDir, 'bates-out');
    const res = await applyBatesNumbering({
      inputPaths: [f1, f2],
      outputDir: outDir,
      prefix: 'CASE-',
      digits: 4,
      startNumber: 10,
      mirrorEvenPages: true,
      skipFirstPage: false,
      exportIndexCsv: true
    });

    expect(res.totalNumberedPages).toBe(5);
    expect(res.nextNumber).toBe(15);
    expect(res.files[0].firstBates).toBe('CASE-0010');
    expect(res.files[0].lastBates).toBe('CASE-0011');
    expect(res.files[1].firstBates).toBe('CASE-0012');
    expect(res.files[1].lastBates).toBe('CASE-0014');
    expect(res.indexCsvPath && fs.existsSync(res.indexCsvPath)).toBe(true);
  });

  test('composeIdCardToA4 与 composeReceiptsGridToA4 输出标准 A4 PDF', async () => {
    expect(getReceiptGridLayout(4)).toEqual({ cols: 2, rows: 2 });
    expect(getReceiptGridLayout(9)).toEqual({ cols: 3, rows: 3 });

    const front = path.join(tmpDir, 'front.png');
    const back = path.join(tmpDir, 'back.png');
    makePng(front, 400, 250);
    makePng(back, 400, 250);

    const idOut = path.join(tmpDir, 'id-a4.pdf');
    await composeIdCardToA4({ frontImagePath: front, backImagePath: back, outputPath: idOut, drawBorder: true });
    const idDoc = await PDFDocument.load(fs.readFileSync(idOut));
    expect(idDoc.getPageCount()).toBe(1);
    const sz = idDoc.getPage(0).getSize();
    expect(Math.abs(sz.width - A4_WIDTH_PT)).toBeLessThan(1);
    expect(Math.abs(sz.height - A4_HEIGHT_PT)).toBeLessThan(1);

    const receiptPdf = path.join(tmpDir, 'r1.pdf');
    await makePdf(receiptPdf, 3);
    const gridOut = path.join(tmpDir, 'grid-a4.pdf');
    const gridRes = await composeReceiptsGridToA4({
      inputPaths: [receiptPdf, front, back],
      outputPath: gridOut,
      perSheet: 4,
      drawCutLines: true
    });
    expect(gridRes.itemCount).toBe(5);
    expect(gridRes.sheetCount).toBe(2);
    expect(fs.existsSync(gridOut)).toBe(true);
  });
});
