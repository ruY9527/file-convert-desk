import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { buildImageContactSheet } from '../src/converter/image-contact-sheet';
import { analyzePdf, formatPdfAnalysisMarkdown } from '../src/converter/pdf-analyzer';
import { mergePdfsSideBySide } from '../src/converter/pdf-side-by-side';

describe('v4.9 Phase 1: Contact Sheet, PDF Analyzer & Side-by-Side', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v49-p1-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('buildImageContactSheet 输出 PNG 与 PDF 联系表', async () => {
    const img1 = path.join(tmpDir, 'a.png');
    const c = createCanvas(120, 80);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(0, 0, 120, 80);
    fs.writeFileSync(img1, c.toBuffer('image/png'));

    const pngOut = path.join(tmpDir, 'sheet.png');
    const r1 = await buildImageContactSheet({ inputPaths: [img1, img1], outputPath: pngOut, columns: 2, rows: 1 });
    expect(r1.format).toBe('png');
    expect(fs.existsSync(pngOut)).toBe(true);

    const pdfOut = path.join(tmpDir, 'sheet.pdf');
    const r2 = await buildImageContactSheet({ inputPaths: [img1, img1], outputPath: pdfOut, format: 'pdf', columns: 1, rows: 1 });
    expect(r2.pageCount).toBe(2);
    expect(fs.existsSync(pdfOut)).toBe(true);
  });

  test('analyzePdf 检出混排页面尺寸与优化建议', async () => {
    const pdfPath = path.join(tmpDir, 'mixed.pdf');
    const doc = await PDFDocument.create();
    doc.addPage([595.28, 841.89]);
    doc.addPage([612, 792]);
    doc.setAuthor('Tester');
    fs.writeFileSync(pdfPath, await doc.save());

    const report = await analyzePdf(pdfPath);
    expect(report.pageCount).toBe(2);
    expect(report.mixedSizes).toBe(true);
    expect(report.hasMetadata).toBe(true);
    expect(formatPdfAnalysisMarkdown(report)).toContain('A4-P');
  });

  test('mergePdfsSideBySide 按最大页数左右并排合成横向对照 PDF', async () => {
    const left = path.join(tmpDir, 'left.pdf');
    const right = path.join(tmpDir, 'right.pdf');
    const out = path.join(tmpDir, 'compare.pdf');

    const d1 = await PDFDocument.create();
    d1.addPage([595, 842]);
    fs.writeFileSync(left, await d1.save());

    const d2 = await PDFDocument.create();
    d2.addPage([595, 842]);
    d2.addPage([595, 842]);
    fs.writeFileSync(right, await d2.save());

    const res = await mergePdfsSideBySide({ leftPath: left, rightPath: right, outputPath: out });
    expect(res.outputPages).toBe(2);
    expect(fs.existsSync(out)).toBe(true);
  });
});
