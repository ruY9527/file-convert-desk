import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import {
  addPageNumbersToPdf, detectBlankPages, nUpPdf
} from '../src/converter/pdf-tools';
import { buildConversionReport, computeSizeDeltaPercent } from '../src/converter';

const mockPageContents: number[] = [];
jest.mock('pdfjs-dist', () => ({
  getDocument: jest.fn(() => ({
    promise: Promise.resolve({
      numPages: mockPageContents.length,
      getPage: jest.fn(async (n: number) => ({
        getViewport: () => ({ width: 10, height: 10 }),
        render: () => ({ promise: Promise.resolve() })
      })),
      destroy: jest.fn(async () => undefined)
    })
  }))
}));
jest.mock('@napi-rs/canvas', () => ({
  createCanvas: jest.fn(() => ({
    getContext: () => ({
      fillStyle: '',
      fillRect: jest.fn(),
      getImageData: () => {
        const idx = canvasCallIndex++;
        const data = new Uint8ClampedArray(10 * 10 * 4);
        data.fill(255);
        const nonWhite = mockPageContents[idx] ?? 0;
        // 每 4 字节代表一个像素的前 3 个通道
        for (let p = 0; p < nonWhite; p++) {
          data[p * 4] = 0;
        }
        return { data };
      }
    })
  }))
}));
let canvasCallIndex = 0;

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v23p3-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

async function makePdf(pages: { blank: boolean }[], filePath: string): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(require('pdf-lib').StandardFonts.Helvetica);
  for (const p of pages) {
    const page = doc.addPage([200, 200]);
    if (!p.blank) page.drawText('Content Page', { x: 20, y: 100, size: 14, font });
  }
  fs.writeFileSync(filePath, await doc.save());
}

describe('v2.3 阶段 3：PDF 进阶小工具与体检报告', () => {
  test('体检报告体积变化百分比（减小为负）', () => {
    expect(computeSizeDeltaPercent(1000, 150)).toBe(-85);
    expect(computeSizeDeltaPercent(1000, 1200)).toBe(20);
    expect(computeSizeDeltaPercent(0, 100)).toBe(0);
  });

  test('buildConversionReport 生成输入输出体积与告警', () => {
    const input = path.join(tmp, 'in.txt');
    const output = path.join(tmp, 'out.txt');
    fs.writeFileSync(input, 'a'.repeat(1000));
    fs.writeFileSync(output, 'b'.repeat(250));
    const report = buildConversionReport(input, output, 250, [{ code: 'TEST', message: '提示' }]);
    expect(report.inputSize).toBe(1000);
    expect(report.outputSize).toBe(250);
    expect(report.sizeDeltaPercent).toBe(-75);
    expect(report.warnings).toHaveLength(1);
  });

  test('叠加页码输出合法 PDF，支持跳过首页与格式', async () => {
    const input = path.join(tmp, 'src.pdf');
    const out = path.join(tmp, 'numbered.pdf');
    await makePdf([{ blank: false }, { blank: false }, { blank: false }], input);
    await addPageNumbersToPdf(input, out, { skipFirstPage: true, format: '1 / N' });
    expect(fs.readFileSync(out).subarray(0, 5).toString()).toBe('%PDF-');
    const doc = await PDFDocument.load(fs.readFileSync(out));
    expect(doc.getPageCount()).toBe(3);
  });

  test('N-up 拼版：3 页 4 合 1 输出 1 页合法 PDF', async () => {
    const input = path.join(tmp, 'src.pdf');
    const out = path.join(tmp, 'nup.pdf');
    await makePdf([{ blank: false }, { blank: false }, { blank: false }], input);
    await nUpPdf(input, out, 4);
    expect(fs.readFileSync(out).subarray(0, 5).toString()).toBe('%PDF-');
    const doc = await PDFDocument.load(fs.readFileSync(out));
    expect(doc.getPageCount()).toBe(1);
  });

  test('N-up 2 合 1：4 页输出 2 页', async () => {
    const input = path.join(tmp, 'src.pdf');
    const out = path.join(tmp, 'nup2.pdf');
    await makePdf([{ blank: false }, { blank: false }, { blank: false }, { blank: false }], input);
    await nUpPdf(input, out, 2);
    const doc = await PDFDocument.load(fs.readFileSync(out));
    expect(doc.getPageCount()).toBe(2);
  });

  test('空白页检测：准确标记纯白页且不误伤有文字页', async () => {
    const input = path.join(tmp, 'mixed.pdf');
    fs.writeFileSync(input, '%PDF-1.4\nfake');
    canvasCallIndex = 0;
    // 100 个像素：第 1、3 页有 20 个非白像素，第 2 页全白
    mockPageContents.length = 0;
    mockPageContents.push(20, 0, 20);
    const blanks = await detectBlankPages(input);
    expect(blanks).toEqual([2]);
  });

  test('非法 N-up 参数报错', async () => {
    const input = path.join(tmp, 'src.pdf');
    await makePdf([{ blank: false }], input);
    await expect(nUpPdf(input, path.join(tmp, 'o.pdf'), 3 as any)).rejects.toThrow();
  });
});
