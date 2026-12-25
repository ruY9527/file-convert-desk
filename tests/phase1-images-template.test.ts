import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import {
  renderFilenameTemplate, sanitizeFilenameComponent, findUnknownTemplateTokens
} from '../src/converter/filename-template';
import { resolvePreservedOutputDir } from '../src/converter/path-safety';
import { scanFolder } from '../src/main/folder-scanner';
import {
  buildPageImageName, normalizeImageOptions, assertLongImageHeight, exportPdfToImages,
  LONG_IMAGE_MAX_HEIGHT, PageImageRenderer
} from '../src/converter/pdf-image-exporter';
import { getOutputPath } from '../src/converter';

jest.mock('pdfjs-dist', () => ({ getDocument: jest.fn() }));
jest.mock('@napi-rs/canvas', () => ({
  createCanvas: jest.fn(() => ({
    getContext: () => ({ drawImage: jest.fn() }),
    toBuffer: () => Buffer.from('LONG-IMG')
  })),
  loadImage: jest.fn(async () => ({}))
}));

const FAKE_DATE = new Date(2026, 11, 23, 9, 5, 3);

describe('v2.2 阶段 1：命名模板与目录保持', () => {
  test('占位符渲染与补零序号', () => {
    expect(renderFilenameTemplate('{name}', { name: 'report', target: 'docx', index: 1, date: FAKE_DATE }))
      .toBe('report');
    expect(renderFilenameTemplate('{name}_{date}_{index:03d}', { name: 'report', target: 'docx', index: 7, date: FAKE_DATE }))
      .toBe('report_2026-12-23_007');
    expect(renderFilenameTemplate('{name}-{datetime}.{target}', { name: 'a', target: 'pdf', index: 1, date: FAKE_DATE }))
      .toBe('a-20261223_090503.pdf');
    expect(renderFilenameTemplate('{index:02d}-{name}', { name: 'x', target: 'md', index: 12, date: FAKE_DATE }))
      .toBe('12-x');
  });

  test('非法字符与尾部点空格清洗', () => {
    expect(sanitizeFilenameComponent('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
    expect(sanitizeFilenameComponent('报告   ...  ')).toBe('报告');
    expect(renderFilenameTemplate('{name}:{target}', { name: 'a/b', target: 'pdf', index: 1, date: FAKE_DATE }))
      .toBe('a_b_pdf');
  });

  test('未识别占位符保留并可检测', () => {
    expect(findUnknownTemplateTokens('{name}_{foo}_{index:03d}')).toEqual(['{foo}']);
    expect(renderFilenameTemplate('{name}_{foo}', { name: 'x', target: 'pdf', index: 1, date: FAKE_DATE }))
      .toBe('x_{foo}');
  });

  test('保留相对目录层级并拦截路径穿越', () => {
    const base = path.resolve('D:/out');
    expect(resolvePreservedOutputDir(base, 'a/b')).toBe(path.resolve(base, 'a', 'b'));
    expect(resolvePreservedOutputDir(base, '')).toBe(base);
    expect(() => resolvePreservedOutputDir(base, '../escape')).toThrow(/上级路径/);
    expect(() => resolvePreservedOutputDir(base, 'C:/Windows')).toThrow(/不合法/);
    expect(() => resolvePreservedOutputDir(base, '/etc/passwd')).toThrow(/不合法/);
    expect(() => resolvePreservedOutputDir(base, 'a/../../b')).toThrow(/上级路径/);
  });

  test('scan-folder 返回与 files 一一对应的 relativeDirs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-scan-'));
    try {
      fs.mkdirSync(path.join(tmp, 'a', 'b'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'root.md'), '# root');
      fs.writeFileSync(path.join(tmp, 'a', 'one.md'), '# one');
      fs.writeFileSync(path.join(tmp, 'a', 'b', 'two.txt'), 'two');
      fs.writeFileSync(path.join(tmp, 'skip.exe'), 'binary');
      const result = scanFolder(tmp);
      expect(result.files.length).toBe(3);
      expect(result.relativeDirs.length).toBe(result.files.length);
      const map = new Map(result.files.map((f, i) => [path.basename(f), result.relativeDirs[i]]));
      expect(map.get('root.md')).toBe('');
      expect(map.get('one.md')).toBe('a');
      expect(map.get('two.txt')).toBe('a/b');
      expect(result.ignoredCount).toBe(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('getOutputPath 应用命名模板与保留层级', () => {
    const root = path.parse(process.cwd()).root;
    const inputPath = path.join(root, 'in', 'a', 'b', 'report.pdf');
    const outputDir = path.join(root, 'out');
    const out = getOutputPath(inputPath, {
      targetFormat: 'docx',
      outputDir,
      filenameTemplate: '{name}_{index:03d}',
      fileIndex: 3,
      relativeDir: 'a/b',
      folderOutputMode: 'preserve'
    }, () => false);
    expect(out).toBe(path.join(outputDir, 'a', 'b', 'report_003.docx'));
  });
});

describe('v2.2 阶段 1：PDF 转图片', () => {
  test('参数归一化与文件名生成', () => {
    const opts = normalizeImageOptions({
      inputPath: 'a.pdf', outputDir: 'out', format: 'jpg', quality: 200, mode: 'files'
    });
    expect(opts.quality).toBe(100);
    expect(opts.scale).toBe(2);
    expect(buildPageImageName('doc', 5, 'png')).toBe('doc_page_005.png');
    expect(() => normalizeImageOptions({ inputPath: '', outputDir: 'o', format: 'png', mode: 'files' }))
      .toThrow(/缺少/);
    expect(() => normalizeImageOptions({ inputPath: 'a.pdf', outputDir: 'o', format: 'gif' as any, mode: 'files' }))
      .toThrow(/PNG/);
  });

  test('纵向长图超高度安全拦截', () => {
    expect(assertLongImageHeight([800, 800, 800], 2)).toBe(4800);
    expect(() => assertLongImageHeight([9000, 9000], 1.5))
      .toThrow(new RegExp(String(LONG_IMAGE_MAX_HEIGHT)));
  });

  test('三种输出模式调用渲染器并校验页数与 results', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-img-'));
    const source = path.join(tmp, 'sample.pdf');
    const doc = await PDFDocument.create();
    doc.addPage([200, 300]);
    doc.addPage([200, 300]);
    fs.writeFileSync(source, await doc.save());

    const destroyed = { value: false };
    const fakePdf = {
      numPages: 2,
      getPage: async (n: number) => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 200 * scale, height: 300 * scale }) }),
      destroy: async () => { destroyed.value = true; }
    };
    const { getDocument } = jest.requireMock('pdfjs-dist');
    getDocument.mockReturnValue({ promise: Promise.resolve(fakePdf) });

    const fakeRender: PageImageRenderer = async function* (pdf, pages) {
      for (const pageNumber of pages) {
        yield { pageNumber, width: 400, height: 600, data: Buffer.from(`IMG-${pageNumber}`) };
      }
    };

    try {
      const filesOut = path.join(tmp, 'files');
      const r1 = await exportPdfToImages({ inputPath: source, outputDir: filesOut, format: 'png', mode: 'files' }, fakeRender);
      expect(r1.outputs).toHaveLength(2);
      expect(fs.existsSync(path.join(filesOut, 'sample_page_001.png'))).toBe(true);
      expect(fs.existsSync(path.join(filesOut, 'sample_page_002.png'))).toBe(true);
      expect(destroyed.value).toBe(true);

      destroyed.value = false;
      const zipOut = path.join(tmp, 'zip');
      const r2 = await exportPdfToImages({ inputPath: source, outputDir: zipOut, format: 'jpg', mode: 'zip', pageRanges: '1' }, fakeRender);
      expect(r2.outputs).toHaveLength(1);
      expect(r2.pageCount).toBe(1);
      expect(fs.readFileSync(r2.outputs[0]).subarray(0, 2).toString()).toBe('PK');
      expect(destroyed.value).toBe(true);

      destroyed.value = false;
      const longOut = path.join(tmp, 'long');
      const r3 = await exportPdfToImages({ inputPath: source, outputDir: longOut, format: 'png', mode: 'long-image' }, fakeRender);
      expect(r3.outputs).toHaveLength(1);
      expect(destroyed.value).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      getDocument.mockReset();
    }
  });
});
