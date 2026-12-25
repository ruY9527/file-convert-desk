import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { applyPdfSeamStamp } from '../src/converter/pdf-seam-stamp';
import { compileMarkdownSlides } from '../src/converter/md-slides';
import { formatTableSummaryMarkdown, summarizeTable } from '../src/converter/table-summary';

describe('v5.1 Phase 1: Seam Stamp, MD Slides & Table Summary', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v51-p1-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('applyPdfSeamStamp 自动切分印章并加盖多页骑缝章', async () => {
    const srcPdf = path.join(tmpDir, 'contract.pdf');
    const dstPdf = path.join(tmpDir, 'stamped.pdf');
    const stampPng = path.join(tmpDir, 'seal.png');

    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    doc.addPage([595, 842]);
    doc.addPage([595, 842]);
    fs.writeFileSync(srcPdf, await doc.save());

    const c = createCanvas(90, 90);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, 90, 90);
    fs.writeFileSync(stampPng, c.toBuffer('image/png'));

    const res = await applyPdfSeamStamp({ inputPath: srcPdf, stampImagePath: stampPng, outputPath: dstPdf, skipFirstPage: true });
    expect(res.stampedPages).toBe(2);
    expect(fs.existsSync(dstPdf)).toBe(true);
  });

  test('compileMarkdownSlides 生成单文件离线 HTML 幻灯片并清洗脚本', () => {
    const res = compileMarkdownSlides({ markdown: '# Slide 1\n---\n## Slide 2\n<script>alert(1)</script>', title: 'Demo' });
    expect(res.slideCount).toBe(2);
    expect(res.html).toContain('1 / 2');
    expect(res.html).not.toContain('<script>alert(1)</script>');
  });

  test('summarizeTable 准确计算分组 count/sum/avg/min/max', () => {
    const csv = path.join(tmpDir, 'sales.csv');
    fs.writeFileSync(csv, 'dept,amount\nSales,100\nSales,200\nEng,50\n', 'utf-8');

    const res = summarizeTable(csv, 'dept', 'amount');
    expect(res.totalRows).toBe(3);
    const sales = res.groups.find(g => g.groupKey === 'Sales');
    expect(sales?.count).toBe(2);
    expect(sales?.sum).toBe(300);
    expect(sales?.avg).toBe(150);
    expect(formatTableSummaryMarkdown(res)).toContain('Sales');
  });
});
