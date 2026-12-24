import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import {
  OCR_MAX_PAGES_MESSAGE, OCR_SEARCHABLE_FONT_WARNING, PdfOcrPageResult,
  buildInvisibleTextContent, buildToUnicodeCMap, combinePdfOcrPages, computeTextPlacement,
  encodeUcs2Hex, extractPdfOcrLines, ocrExtensionForFormat, runPdfOcr, selectOcrPages
} from '../src/converter/pdf-ocr';
import { OcrLineConfidence, extractLineConfidences, runBatchOcr } from '../src/converter/ocr-service';

let mockPdfPageCount = 3;
jest.mock('../src/converter/dynamic-import', () => ({
  loadPdfJs: jest.fn(async () => ({
    getDocument: jest.fn(() => ({
      promise: Promise.resolve({
        numPages: mockPdfPageCount,
        destroy: async () => undefined
      })
    }))
  }))
}));

const mockCreateWorker = jest.fn();
jest.mock('tesseract.js', () => ({
  OEM: { LSTM_ONLY: 1 },
  createWorker: (...args: unknown[]) => mockCreateWorker(...args)
}));

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v34p3-'));
  mockCreateWorker.mockReset();
  mockPdfPageCount = 3;
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function makePdf(filePath: string, pageCount = 1): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PDFDocument } = require('pdf-lib') as typeof import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) doc.addPage([300, 200]);
  fs.writeFileSync(filePath, await doc.save());
}

function line(text: string, confidence = 90, bbox?: OcrLineConfidence['bbox']): OcrLineConfidence {
  return { lineNumber: 1, confidence, text, ...(bbox ? { bbox } : {}) };
}

async function extractInflatedStreams(pdfPath: string): Promise<string[]> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PDFDocument } = require('pdf-lib') as typeof import('pdf-lib');
  const doc = await PDFDocument.load(fs.readFileSync(pdfPath));
  const texts: string[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const inline = obj as unknown as { contents?: Uint8Array; dict?: unknown };
    if (inline.dict && inline.contents instanceof Uint8Array) {
      try {
        texts.push(zlib.inflateSync(Buffer.from(inline.contents)).toString('utf-8'));
      } catch {
        try {
          texts.push(Buffer.from(inline.contents).toString('utf-8'));
        } catch { /* 跳过非文本流 */ }
      }
    }
  }
  return texts;
}

describe('v3.4 阶段 3：PDF OCR 纯函数与页面选择', () => {
  test('selectOcrPages 支持留空全选、范围合并、越界与 200 页上限保护', () => {
    expect(selectOcrPages(undefined, 3)).toEqual([1, 2, 3]);
    expect(selectOcrPages('', 3)).toEqual([1, 2, 3]);
    expect(selectOcrPages('1,3', 4)).toEqual([1, 3]);
    expect(selectOcrPages('3-4', 5)).toEqual([3, 4]);
    expect(() => selectOcrPages(undefined, 0)).toThrow('没有可处理的页面');
    expect(() => selectOcrPages('1-4', 3)).toThrow('超出');
    expect(() => selectOcrPages('1-201', 300)).toThrow(OCR_MAX_PAGES_MESSAGE);
    expect(() => selectOcrPages('1-3', 3, 2)).toThrow(OCR_MAX_PAGES_MESSAGE);
    expect(selectOcrPages('1-2', 2, 2)).toEqual([1, 2]);
  });

  test('encodeUcs2Hex 输出 UTF-16BE 十六进制并将非 BMP 降级', () => {
    expect(encodeUcs2Hex('A中')).toBe('00414E2D');
    expect(encodeUcs2Hex('中')).toBe('4E2D');
    expect(encodeUcs2Hex('😀')).toBe('003F');
    expect(encodeUcs2Hex('')).toBe('');
  });

  test('buildToUnicodeCMap 生成恒等映射且超 100 字符分块', () => {
    const cmap = buildToUnicodeCMap('A中');
    expect(cmap).toContain('<0041> <0041>');
    expect(cmap).toContain('<4E2D> <4E2D>');
    expect(cmap).toContain('2 beginbfchar');
    expect(cmap).toContain('begincodespacerange');
    expect(cmap).toContain('/FCD-UTF16');

    const many = Array.from({ length: 205 }, (_, i) => String.fromCharCode(0x4e00 + i)).join('');
    const big = buildToUnicodeCMap(many);
    expect(big).toContain('100 beginbfchar');
    expect(big).toContain('5 beginbfchar');
    expect((big.match(/beginbfchar/g) || []).length).toBe(3);
  });

  test('computeTextPlacement 计算位置/字号并兼容旋转页面', () => {
    const identity = computeTextPlacement(
      { x0: 10, y0: 20, x1: 110, y1: 40 },
      (x, y) => [x, y]
    );
    expect(identity.x).toBe(10);
    expect(identity.y).toBe(40);
    expect(identity.angle).toBeCloseTo(0, 5);
    expect(identity.fontSize).toBeCloseTo(20 * 0.82, 5);

    const rotated = computeTextPlacement(
      { x0: 10, y0: 20, x1: 110, y1: 40 },
      (x, y) => [y, 1000 - x]
    );
    expect(rotated.x).toBe(40);
    expect(rotated.y).toBe(990);
    expect(rotated.angle).toBeCloseTo(-Math.PI / 2, 5);
  });

  test('buildInvisibleTextContent 使用 3 Tr 不可见文本与 Tm 矩阵', () => {
    const content = buildInvisibleTextContent([
      { ...line('中文', 95), placement: { x: 5, y: 6, angle: 0, fontSize: 12 } },
      line('无定位'),
      { lineNumber: 3, confidence: 90, text: '   ', placement: { x: 1, y: 1, angle: 0, fontSize: 8 } }
    ], 'FCDOcr');
    expect(content.startsWith('q\n')).toBe(true);
    expect(content.endsWith('\nQ')).toBe(true);
    expect(content).toContain('BT 3 Tr /FCDOcr 12.00 Tf');
    expect(content).toContain('1.0000 0.0000 0.0000 1.0000 5.00 6.00 Tm <4E2D6587> Tj ET');
    expect(content).not.toContain('无定位');
    expect(content.split('BT ').length - 1).toBe(1);
  });

  test('extractLineConfidences 透传 tesseract 行级 bbox', () => {
    const parsed = extractLineConfidences({
      lines: [
        { text: 'hello', confidence: 88, bbox: { x0: 1, y0: 2, x1: 3, y1: 4 } },
        { text: 'no-bbox', confidence: 60 }
      ]
    }, 70);
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].bbox).toEqual({ x0: 1, y0: 2, x1: 3, y1: 4 });
    expect(parsed.lines[1].bbox).toBeUndefined();
    expect(parsed.lowConfidenceLineNumbers).toEqual([2]);
    expect(extractPdfOcrLines({
      lines: [{ text: 'x', confidence: 91, bbox: { x0: 0, y0: 0, x1: 8, y1: 10 } }]
    })[0].bbox.x1).toBe(8);
  });

  test('combinePdfOcrPages 汇总文本并映射全局低置信度行号', () => {
    const pages: PdfOcrPageResult[] = [
      { page: 1, text: 'a\nb', lines: [], lowConfidenceLines: [2] },
      { page: 2, text: 'c\nd\ne', lines: [], lowConfidenceLines: [1, 3] }
    ];
    const combined = combinePdfOcrPages(pages);
    expect(combined.text).toBe('a\nb\n\nc\nd\ne');
    expect(combined.lowConfidenceLineNumbers).toEqual([2, 4, 6]);
  });

  test('输出扩展名映射', () => {
    expect(ocrExtensionForFormat('searchable-pdf')).toBe('pdf');
    expect(ocrExtensionForFormat('md')).toBe('md');
    expect(ocrExtensionForFormat('docx')).toBe('docx');
    expect(ocrExtensionForFormat('txt')).toBe('txt');
  });
});

describe('v3.4 阶段 3：可检索双层 PDF 合成与 runPdfOcr 编排', () => {
  test('扫码件 PDF 输出 MD 并透传进度与全局低置信度行号', async () => {
    const input = path.join(tmp, 'scan.pdf');
    await makePdf(input, 3);
    mockPdfPageCount = 3;
    const outputPath = path.join(tmp, 'out', 'scan.md');
    let seenPages: number[] = [];
    const progress: unknown[] = [];

    const result = await runPdfOcr({
      inputPath: input,
      language: 'chi_sim+eng',
      outputFormat: 'md',
      outputPath,
      pageRanges: '2-3',
      onProgress: info => progress.push(info)
    }, async options => {
      seenPages = options.pages;
      const pages: PdfOcrPageResult[] = options.pages.map(page => ({
        page,
        text: `page-${page}-line1\npage-${page}-line2`,
        lines: [],
        lowConfidenceLines: [2]
      }));
      options.onProgress?.({ page: 2, totalPages: 2, percent: 50 });
      options.onProgress?.({ page: 3, totalPages: 2, percent: 100 });
      return { pages, cancelled: false, warnings: [] };
    });

    expect(seenPages).toEqual([2, 3]);
    expect(result.processedPages).toEqual([2, 3]);
    expect(result.totalPages).toBe(3);
    expect(result.cancelled).toBe(false);
    expect(result.text).toBe('page-2-line1\npage-2-line2\n\npage-3-line1\npage-3-line2');
    expect(result.lowConfidenceLineNumbers).toEqual([2, 5]);
    expect(fs.readFileSync(outputPath, 'utf-8')).toBe(result.text);
    expect(progress).toHaveLength(2);
  });

  test('双层 PDF 注入不可见中英文本并保留原页面与字体资源', async () => {
    const input = path.join(tmp, 'scan.pdf');
    await makePdf(input, 2);
    mockPdfPageCount = 2;
    const outputPath = path.join(tmp, 'out', 'searchable.pdf');
    const placement = { x: 40, y: 120, angle: 0, fontSize: 12 };

    const result = await runPdfOcr({
      inputPath: input,
      language: 'chi_sim+eng',
      outputFormat: 'searchable-pdf',
      outputPath
    }, async options => ({
      pages: options.pages.map(page => ({
        page,
        text: page === 1 ? 'Hello 中文' : 'Second 页',
        lines: [
          { ...line(page === 1 ? 'Hello 中文' : 'Second 页', 92), placement }
        ],
        lowConfidenceLines: []
      })),
      cancelled: false,
      warnings: []
    }));

    expect(fs.existsSync(outputPath)).toBe(true);
    expect(result.warnings).toContain(OCR_SEARCHABLE_FONT_WARNING);
    expect(result.outputFormat).toBe('searchable-pdf');

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PDFDocument } = require('pdf-lib') as typeof import('pdf-lib');
    const doc = await PDFDocument.load(fs.readFileSync(outputPath));
    expect(doc.getPageCount()).toBe(2);
    const raw = Buffer.from(fs.readFileSync(outputPath)).toString('latin1');
    const streams = await extractInflatedStreams(outputPath);
    const content = streams.join('\n');
    expect(raw).toContain('%PDF-');
    expect(raw).toContain('STSong-Light');
    expect(raw).toContain('ToUnicode');
    expect(raw).toContain('UniGB-UCS2-H');
    expect(content).toMatch(/BT 3 Tr \/FCDOcr-\d+/);
    expect(content).toContain('Tj ET');
    expect(content).toContain('00480065006C006C006F');
    expect(content).toContain('4E2D6587');
    expect(content).toContain('/CIDInit /ProcSet findresource begin');
  });

  test('未识别到文字时双层 PDF 仍可输出并给出告警', async () => {
    const input = path.join(tmp, 'blank.pdf');
    await makePdf(input, 1);
    mockPdfPageCount = 1;
    const outputPath = path.join(tmp, 'blank-out.pdf');
    const result = await runPdfOcr({
      inputPath: input,
      language: 'eng',
      outputFormat: 'searchable-pdf',
      outputPath
    }, async options => ({
      pages: options.pages.map(page => ({ page, text: '', lines: [], lowConfidenceLines: [] })),
      cancelled: false,
      warnings: []
    }));
    expect(result.warnings.some(w => w.includes('未识别到任何文字'))).toBe(true);
    expect(fs.existsSync(outputPath)).toBe(true);
  });

  test('导出 DOCX 复用既有文本转换器（ZIP 容器）', async () => {
    const input = path.join(tmp, 'scan.pdf');
    await makePdf(input, 1);
    mockPdfPageCount = 1;
    const outputPath = path.join(tmp, 'scan.docx');
    const result = await runPdfOcr({
      inputPath: input,
      language: 'eng',
      outputFormat: 'docx',
      outputPath
    }, async options => ({
      pages: options.pages.map(page => ({
        page, text: 'Hello OCR', lines: [], lowConfidenceLines: []
      })),
      cancelled: false,
      warnings: []
    }));
    expect(result.outputFormat).toBe('docx');
    expect(fs.existsSync(outputPath)).toBe(true);
    expect(fs.readFileSync(outputPath).subarray(0, 2).toString()).toBe('PK');
  });

  test('取消后不写出输出文件并返回 cancelled', async () => {
    const input = path.join(tmp, 'scan.pdf');
    await makePdf(input, 2);
    mockPdfPageCount = 2;
    const outputPath = path.join(tmp, 'cancelled.md');
    const result = await runPdfOcr({
      inputPath: input,
      language: 'eng',
      outputFormat: 'md',
      outputPath
    }, async () => ({ pages: [], cancelled: true, warnings: [] }));
    expect(result.cancelled).toBe(true);
    expect(fs.existsSync(outputPath)).toBe(false);
  });

  test('缺少输出路径或输入文件不存在时拒绝执行', async () => {
    await expect(runPdfOcr({} as never)).rejects.toThrow('缺少输出路径');
    await expect(runPdfOcr({
      inputPath: path.join(tmp, 'missing.pdf'),
      language: 'eng',
      outputFormat: 'txt',
      outputPath: path.join(tmp, 'o.txt')
    })).rejects.toThrow('找不到要识别的 PDF 文件');
  });
});

describe('v3.4 阶段 3：多图批量 OCR（单 Worker 复用 / 进度 / 取消）', () => {
  const makeImage = (name: string) => {
    const file = path.join(tmp, name);
    fs.writeFileSync(file, `fake-${name}`);
    return file;
  };

  test('批量识别复用同一个 Worker、逐图输出并汇报进度', async () => {
    const imgA = makeImage('a.png');
    const imgB = makeImage('b.png');
    const outDir = path.join(tmp, 'batch-out');
    let call = 0;
    const recognize = jest.fn(async () => {
      call += 1;
      return {
        data: {
          text: call === 1 ? 'first line\nsecond line' : 'third line',
          lines: call === 1
            ? [
              { text: 'first line', confidence: 90, bbox: { x0: 1, y0: 2, x1: 30, y1: 22 } },
              { text: 'second line', confidence: 40 }
            ]
            : [{ text: 'third line', confidence: 40 }]
        }
      };
    });
    const terminate = jest.fn(async () => undefined);
    mockCreateWorker.mockResolvedValue({ recognize, terminate });

    const progress: { index: number; total: number; percent: number }[] = [];
    const result = await runBatchOcr({
      inputPaths: [imgA, imgB],
      language: 'eng',
      threshold: 70,
      mergeIntoSingle: false,
      outputFormat: 'md',
      outputDir: outDir,
      onProgress: info => progress.push(info)
    });

    expect(mockCreateWorker).toHaveBeenCalledTimes(1);
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(result.cancelled).toBe(false);
    expect(result.outputs).toEqual([
      path.join(outDir, 'a.ocr.md'),
      path.join(outDir, 'b.ocr.md')
    ]);
    expect(fs.readFileSync(path.join(outDir, 'a.ocr.md'), 'utf-8')).toBe('first line\nsecond line');
    expect(fs.readFileSync(path.join(outDir, 'b.ocr.md'), 'utf-8')).toBe('third line');
    expect(result.items[0].lowConfidenceLines).toEqual([2]);
    expect(result.items[1].lowConfidenceLineNumbers).toEqual([4]);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1].percent).toBe(100);
  });

  test('合并为单个文档输出 ocr-batch.<fmt>', async () => {
    const imgA = makeImage('a.png');
    const imgB = makeImage('b.png');
    const outDir = path.join(tmp, 'merged-out');
    const recognize = jest.fn()
      .mockResolvedValueOnce({ data: { text: 'A', lines: [{ text: 'A', confidence: 90 }] } })
      .mockResolvedValueOnce({ data: { text: 'B', lines: [{ text: 'B', confidence: 90 }] } });
    mockCreateWorker.mockResolvedValue({ recognize, terminate: jest.fn(async () => undefined) });

    const result = await runBatchOcr({
      inputPaths: [imgA, imgB],
      language: 'eng',
      mergeIntoSingle: true,
      outputFormat: 'txt',
      outputDir: outDir
    });
    expect(result.outputs).toEqual([path.join(outDir, 'ocr-batch.txt')]);
    expect(fs.readFileSync(path.join(outDir, 'ocr-batch.txt'), 'utf-8')).toBe('A\n\nB');
    expect(result.text).toBe('A\n\nB');
  });

  test('中途取消保留已完成输出并释放 Worker', async () => {
    const imgA = makeImage('a.png');
    const imgB = makeImage('b.png');
    const outDir = path.join(tmp, 'cancel-out');
    const recognize = jest.fn(async () => ({ data: { text: 'done', lines: [{ text: 'done', confidence: 90 }] } }));
    const terminate = jest.fn(async () => undefined);
    mockCreateWorker.mockResolvedValue({ recognize, terminate });

    const result = await runBatchOcr({
      inputPaths: [imgA, imgB],
      language: 'eng',
      mergeIntoSingle: false,
      outputFormat: 'txt',
      outputDir: outDir,
      isCancelled: () => fs.existsSync(path.join(outDir, 'a.ocr.txt'))
    });

    expect(result.cancelled).toBe(true);
    expect(recognize).toHaveBeenCalledTimes(1);
    expect(result.outputs).toEqual([path.join(outDir, 'a.ocr.txt')]);
    expect(fs.existsSync(path.join(outDir, 'b.ocr.txt'))).toBe(false);
    expect(fs.readFileSync(path.join(outDir, 'a.ocr.txt'), 'utf-8')).toBe('done');
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  test('空输入或缺少输出目录时拒绝执行', async () => {
    await expect(runBatchOcr({
      inputPaths: [],
      language: 'eng',
      mergeIntoSingle: false,
      outputFormat: 'md',
      outputDir: path.join(tmp, 'o')
    })).rejects.toThrow('请至少选择一张图片');
    await expect(runBatchOcr({
      inputPaths: [makeImage('x.png')],
      language: 'eng',
      mergeIntoSingle: false,
      outputFormat: 'md',
      outputDir: ''
    })).rejects.toThrow('缺少输出目录');
  });
});
