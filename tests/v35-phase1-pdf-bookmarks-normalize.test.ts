import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  bookmarksToMarkdown, encodePdfTextHex, markdownToBookmarks, normalizeBookmarkNodes,
  PdfBookmarkNode, readPdfBookmarks, writePdfBookmarks
} from '../src/converter/pdf-bookmarks';
import {
  normalizePdfPages, computeCroppedBox, resolveCropPages, resolveTargetDimensions,
  STANDARD_PAGE_SIZES, MIN_REMAINING_PT
} from '../src/converter/pdf-page-box';
import { mergePdfs } from '../src/converter/pdf-tools';
import { PDF_RECIPE_STEP_TYPES, normalizePdfPipelineRecipe, runPdfRecipe } from '../src/main/pdf-pipeline';
import { loadPdfJs } from '../src/converter/dynamic-import';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PDFDocument, StandardFonts } = require('pdf-lib') as typeof import('pdf-lib');

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v35p1-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function makePdf(
  filePath: string,
  pages: { width?: number; height?: number; text?: string }[] = [{ text: 'Page' }]
): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const spec of pages) {
    const page = doc.addPage([spec.width ?? 300, spec.height ?? 200]);
    if (spec.text) page.drawText(spec.text, { x: 20, y: 150, size: 12, font });
  }
  fs.writeFileSync(filePath, await doc.save());
}

describe('v3.5 阶段 1：PDF 书签编码与校验', () => {
  test('encodePdfTextHex 输出 UTF-16BE BOM（FEFF）十六进制且中文/日文/繁体正确', () => {
    expect(encodePdfTextHex('中')).toBe('FEFF4E2D');
    expect(encodePdfTextHex('A')).toBe('FEFF0041');
    expect(encodePdfTextHex('章节')).toBe('FEFF7AE08282');
    expect(encodePdfTextHex('設計')).toBe('FEFF8A2D8A08');
    expect(encodePdfTextHex('日本語')).toBe('FEFF65E5672C8A9E');
  });

  test('normalizeBookmarkNodes 强制校验标题、页码与层级', () => {
    expect(normalizeBookmarkNodes([{ title: '  第一章 \n 概述 ', page: 1, children: [{ title: '1.1', page: '2' }] }], 3))
      .toEqual([{ title: '第一章 概述', page: 1, children: [{ title: '1.1', page: 2 }] }]);
    expect(() => normalizeBookmarkNodes([{ title: '', page: 1 }], 3)).toThrow(/标题不能为空/);
    expect(() => normalizeBookmarkNodes([{ title: '越界', page: 0 }], 3)).toThrow(/超出 1-3/);
    expect(() => normalizeBookmarkNodes([{ title: '越界', page: 4 }], 3)).toThrow(/超出 1-3/);
    expect(() => normalizeBookmarkNodes([{ title: '小数', page: 1.5 }], 3)).toThrow(/页码/);
    const tooDeep: PdfBookmarkNode = {
      title: 'L1', page: 1,
      children: [{ title: 'L2', page: 1, children: [{ title: 'L3', page: 1, children: [{ title: 'L4', page: 1 }] }] }]
    };
    expect(() => normalizeBookmarkNodes([tooDeep], 3)).toThrow(/最多支持 3 级/);
    expect(() => normalizeBookmarkNodes('bad', 3)).toThrow(/格式不正确/);
  });

  test('Markdown 目录与书签树双向互导，非法行忽略、超层级报错', () => {
    const md = [
      '# 目录（非规范行忽略）',
      '- 第一章 概述 :: 1',
      '  - 1.1 背景 :: 2',
      '    - 1.1.1 细节 :: 3',
      '- 第二章 設計 :: 4',
      'not a bookmark',
      '- 非法页码 :: 0'
    ].join('\n');
    const nodes = markdownToBookmarks(md);
    expect(nodes).toEqual([
      { title: '第一章 概述', page: 1, children: [{ title: '1.1 背景', page: 2, children: [{ title: '1.1.1 细节', page: 3 }] }] },
      { title: '第二章 設計', page: 4 }
    ]);
    const exported = bookmarksToMarkdown(nodes);
    expect(exported).toBe(['- 第一章 概述 :: 1', '  - 1.1 背景 :: 2', '    - 1.1.1 细节 :: 3', '- 第二章 設計 :: 4', ''].join('\n'));
    expect(markdownToBookmarks(exported)).toEqual(nodes);
    expect(() => markdownToBookmarks('- 一级 :: 1\n  - 二级 :: 1\n    - 三级 :: 1\n      - 四级 :: 1')).toThrow(/最多支持 3 级/);
    expect(bookmarksToMarkdown([])).toBe('');
  });

  test('writePdfBookmarks 写入嵌套中文书签并被 pdfjs-dist getOutline 正确读取', async () => {
    const source = path.join(tmp, 'source.pdf');
    const output = path.join(tmp, 'out.pdf');
    await makePdf(source, [{ text: 'P1' }, { text: 'P2' }, { text: 'P3' }, { text: 'P4' }]);
    const nodes: PdfBookmarkNode[] = [
      { title: '第一章 绪论', page: 1, children: [{ title: '1.1 背景', page: 2 }, { title: '1.2 目標', page: 3 }] },
      { title: 'Chapter 2 設計', page: 4 }
    ];
    await writePdfBookmarks(source, output, nodes);

    const bytes = fs.readFileSync(output);
    // 十六进制文本串以 <FEFF...> 写入（ASCII 十六进制携带 UTF-16BE BOM），中文不再乱码
    const raw = bytes.toString('latin1');
    expect(raw).toContain('FEFF7B2C4E007AE0');
    expect(raw).toContain('FEFF00430068006100700074006500720020003200208A2D8A08');

    const readBack = await readPdfBookmarks(output);
    expect(readBack.numPages).toBe(4);
    expect(readBack.bookmarks).toEqual(nodes);

    // 直接使用 pdfjs-dist getOutline() 验证中文书签与页码映射
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
    try {
      const outline = await pdf.getOutline();
      expect(outline?.map(item => item.title)).toEqual(['第一章 绪论', 'Chapter 2 設計']);
      const firstDest = Array.isArray(outline![0].dest) ? outline![0].dest : await pdf.getDestination(outline![0].dest as string);
      expect(firstDest).toBeTruthy();
      expect(await pdf.getPageIndex(firstDest![0] as never)).toBe(0);
      expect(outline![0].items.map(item => item.title)).toEqual(['1.1 背景', '1.2 目標']);
      const childDest = Array.isArray(outline![0].items[0].dest)
        ? outline![0].items[0].dest : await pdf.getDestination(outline![0].items[0].dest as string);
      expect(childDest).toBeTruthy();
      expect(await pdf.getPageIndex(childDest![0] as never)).toBe(1);
    } finally {
      await pdf.destroy();
    }
  });

  test('写入前页码越界抛错且不产生输出文件；无书签 PDF 读取为空', async () => {
    const source = path.join(tmp, 'source.pdf');
    const badOut = path.join(tmp, 'bad.pdf');
    await makePdf(source, [{ text: 'P1' }, { text: 'P2' }]);
    await expect(writePdfBookmarks(source, badOut, [{ title: '越界', page: 3 }])).rejects.toThrow(/超出 1-2/);
    expect(fs.existsSync(badOut)).toBe(false);

    const res = await readPdfBookmarks(source);
    expect(res.bookmarks).toEqual([]);
    expect(res.numPages).toBe(2);
  });
});

describe('v3.5 阶段 1：合并自动书签与页面尺寸统一/裁边', () => {
  test('mergePdfs autoBookmarks 按文件名生成一级书签并指向各文件起始页', async () => {
    const a = path.join(tmp, '第一章 概述.pdf');
    const b = path.join(tmp, '第二章 设计.pdf');
    const plain = path.join(tmp, 'merged-plain.pdf');
    const bookmarked = path.join(tmp, 'merged-bookmarked.pdf');
    await makePdf(a, [{ text: 'A1' }, { text: 'A2' }]);
    await makePdf(b, [{ text: 'B1' }]);

    await mergePdfs([a, b], plain);
    await mergePdfs([a, b], bookmarked, { autoBookmarks: true });

    expect((await readPdfBookmarks(plain)).bookmarks).toEqual([]);
    const res = await readPdfBookmarks(bookmarked);
    expect(res.numPages).toBe(3);
    expect(res.bookmarks).toEqual([
      { title: '第一章 概述', page: 1 },
      { title: '第二章 设计', page: 3 }
    ]);
  });

  test('computeCroppedBox 支持 mm/% 换算并在剩余宽高不足 20pt 时报错', () => {
    const box = { x: 0, y: 0, width: 600, height: 800 };
    const mm = computeCroppedBox(box, { unit: 'mm', top: 10, right: 20, bottom: 30, left: 40, applyTo: 'all' }, 1);
    const mmPt = 72 / 25.4;
    expect(mm.x).toBeCloseTo(40 * mmPt, 4);
    expect(mm.width).toBeCloseTo(600 - 60 * mmPt, 4);
    expect(mm.y).toBeCloseTo(30 * mmPt, 4);
    expect(mm.height).toBeCloseTo(800 - 40 * mmPt, 4);

    const pct = computeCroppedBox(box, { unit: 'percent', top: 10, right: 25, bottom: 5, left: 25, applyTo: 'all' }, 1);
    expect(pct.x).toBeCloseTo(150, 4);
    expect(pct.width).toBeCloseTo(300, 4);
    expect(pct.y).toBeCloseTo(40, 4);
    expect(pct.height).toBeCloseTo(680, 4);
    // 恰好剩余 20pt 允许
    expect(computeCroppedBox({ x: 0, y: 0, width: 100, height: 100 },
      { unit: 'percent', top: 40, right: 40, bottom: 40, left: 40, applyTo: 'all' }, 1).width)
      .toBeCloseTo(MIN_REMAINING_PT, 4);
    expect(() => computeCroppedBox({ ...box, width: 100 },
      { unit: 'percent', top: 0, right: 45, bottom: 0, left: 45, applyTo: 'all' }, 2))
      .toThrow(/第 2 页裁切后剩余宽度不足 20pt/);
    expect(() => computeCroppedBox(box, { unit: 'mm', top: 300, right: 0, bottom: 0, left: 0, applyTo: 'all' }, 2))
      .toThrow(/剩余高度不足/);
    expect(() => computeCroppedBox(box, { unit: 'mm', top: -1, right: 0, bottom: 0, left: 0, applyTo: 'all' }, 1))
      .toThrow(/不小于 0/);
  });

  test('resolveCropPages / resolveTargetDimensions 奇偶页、页码范围与自动横放', () => {
    const crop = { unit: 'mm', top: 0, right: 0, bottom: 0, left: 0 } as const;
    expect(resolveCropPages({ ...crop, applyTo: 'all' }, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(resolveCropPages({ ...crop, applyTo: 'odd' }, 5)).toEqual([1, 3, 5]);
    expect(resolveCropPages({ ...crop, applyTo: 'even' }, 5)).toEqual([2, 4]);
    expect(resolveCropPages({ ...crop, applyTo: 'ranges', pageRanges: '2-3, 5' }, 5)).toEqual([2, 3, 5]);
    expect(() => resolveCropPages({ ...crop, applyTo: 'ranges', pageRanges: '' }, 5)).toThrow(/页码范围/);

    expect(resolveTargetDimensions('A4', false, 800, 600)).toEqual([STANDARD_PAGE_SIZES.A4[0], STANDARD_PAGE_SIZES.A4[1]]);
    expect(resolveTargetDimensions('A4', true, 800, 600)).toEqual([STANDARD_PAGE_SIZES.A4[1], STANDARD_PAGE_SIZES.A4[0]]);
    expect(resolveTargetDimensions('A4', true, 600, 800)).toEqual([STANDARD_PAGE_SIZES.A4[0], STANDARD_PAGE_SIZES.A4[1]]);
    expect(() => resolveTargetDimensions('B8' as never, false, 100, 100)).toThrow(/A4 \/ Letter \/ A3 \/ B5/);
  });

  test('normalizePdfPages 仅裁边：mm 全页、奇数页与指定页码范围分别生效', async () => {
    const source = path.join(tmp, 'crop-src.pdf');
    await makePdf(source, [{ width: 600, height: 800, text: 'P1' }, { width: 600, height: 800, text: 'P2' }]);

    const outAll = path.join(tmp, 'crop-all.pdf');
    await normalizePdfPages(source, outAll, { crop: { unit: 'mm', top: 5, right: 10, bottom: 5, left: 10, applyTo: 'all' } });
    const docAll = await PDFDocument.load(fs.readFileSync(outAll));
    const mmPt = 72 / 25.4;
    for (const page of docAll.getPages()) {
      const cb = page.getCropBox();
      expect(cb.x).toBeCloseTo(10 * mmPt, 3);
      expect(cb.width).toBeCloseTo(600 - 20 * mmPt, 3);
      expect(cb.height).toBeCloseTo(800 - 10 * mmPt, 3);
    }

    const outOdd = path.join(tmp, 'crop-odd.pdf');
    await normalizePdfPages(source, outOdd, { crop: { unit: 'percent', top: 0, right: 10, bottom: 0, left: 10, applyTo: 'odd' } });
    const docOdd = await PDFDocument.load(fs.readFileSync(outOdd));
    expect(docOdd.getPages()[0].getCropBox().width).toBeCloseTo(480, 3);
    expect(docOdd.getPages()[1].getCropBox().width).toBeCloseTo(600, 3);

    const outRange = path.join(tmp, 'crop-range.pdf');
    await normalizePdfPages(source, outRange, { crop: { unit: 'mm', top: 0, right: 0, bottom: 10, left: 0, applyTo: 'ranges', pageRanges: '2' } });
    const docRange = await PDFDocument.load(fs.readFileSync(outRange));
    expect(docRange.getPages()[0].getCropBox().height).toBeCloseTo(800, 3);
    expect(docRange.getPages()[1].getCropBox().height).toBeCloseTo(800 - 10 * mmPt, 3);
  });

  test('normalizePdfPages 尺寸统一：A4 等比居中、宽页自动横放、内容可提取', async () => {
    const source = path.join(tmp, 'size-src.pdf');
    await makePdf(source, [{ width: 800, height: 600, text: 'LANDSCAPE_TEXT' }, { width: 600, height: 800, text: 'PORTRAIT_TEXT' }]);
    const out = path.join(tmp, 'normalized.pdf');
    await normalizePdfPages(source, out, { targetSize: 'A4', autoOrientation: true });
    const doc = await PDFDocument.load(fs.readFileSync(out));
    expect(doc.getPageCount()).toBe(2);
    const [land, port] = doc.getPages().map(p => p.getSize());
    expect(land.width).toBeCloseTo(STANDARD_PAGE_SIZES.A4[1], 2);
    expect(land.height).toBeCloseTo(STANDARD_PAGE_SIZES.A4[0], 2);
    expect(port.width).toBeCloseTo(STANDARD_PAGE_SIZES.A4[0], 2);
    expect(port.height).toBeCloseTo(STANDARD_PAGE_SIZES.A4[1], 2);

    // 内容未丢失：用 pdfjs 提取文字
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(out)) }).promise;
    try {
      const extract = async (index: number) => {
        const content = await (await pdf.getPage(index)).getTextContent();
        return content.items.map(item => ('str' in item ? item.str : '')).join('');
      };
      expect(await extract(1)).toContain('LANDSCAPE_TEXT');
      expect(await extract(2)).toContain('PORTRAIT_TEXT');
    } finally {
      await pdf.destroy();
    }

    // 同时裁边与尺寸统一：先裁 CropBox 再按可见区域缩放
    const outBoth = path.join(tmp, 'normalized-crop.pdf');
    await normalizePdfPages(source, outBoth, {
      targetSize: 'Letter',
      crop: { unit: 'percent', top: 10, right: 10, bottom: 10, left: 10, applyTo: 'all' }
    });
    const both = await PDFDocument.load(fs.readFileSync(outBoth));
    expect(both.getPageCount()).toBe(2);
    for (const page of both.getPages()) {
      expect(page.getSize().width).toBeCloseTo(612, 2);
      expect(page.getSize().height).toBeCloseTo(792, 2);
    }
  });

  test('normalizePdfPages 参数错误与不足 20pt 时不输出文件', async () => {
    const source = path.join(tmp, 'err-src.pdf');
    await makePdf(source, [{ width: 100, height: 100, text: 'X' }]);
    const out = path.join(tmp, 'never.pdf');
    await expect(normalizePdfPages(source, out, {})).rejects.toThrow(/请指定目标纸张尺寸或裁切边距/);
    await expect(normalizePdfPages(source, out, { crop: { unit: 'percent', top: 0, right: 45, bottom: 0, left: 45, applyTo: 'all' } }))
      .rejects.toThrow(/剩余宽度不足 20pt/);
    expect(fs.existsSync(out)).toBe(false);
    await expect(normalizePdfPages(path.join(tmp, 'missing.pdf'), out, { targetSize: 'A4' })).rejects.toThrow(/找不到文件/);
  });

  test('PdfPipelineRecipe 纳入 normalize-page-size 步骤并可编排执行', async () => {
    expect(PDF_RECIPE_STEP_TYPES).toContain('normalize-page-size');
    const recipe = normalizePdfPipelineRecipe({
      id: 'r-norm',
      name: '统一 A4',
      steps: [
        { type: 'merge', enabled: true },
        { type: 'normalize-page-size', enabled: true, params: { targetSize: 'A4', autoOrientation: true } }
      ]
    });
    expect(recipe?.steps.map(s => s.type)).toEqual(['merge', 'normalize-page-size']);

    const a = path.join(tmp, 'a.pdf');
    const b = path.join(tmp, 'b.pdf');
    const out = path.join(tmp, 'recipe-out.pdf');
    await makePdf(a, [{ width: 800, height: 600, text: 'A' }]);
    await makePdf(b, [{ width: 500, height: 700, text: 'B' }]);
    const res = await runPdfRecipe({ inputPaths: [a, b], outputPath: out, recipe: recipe! });
    expect(res.steps).toEqual(['merge', 'normalize-page-size']);
    const doc = await PDFDocument.load(fs.readFileSync(out));
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPages()[0].getSize().width).toBeCloseTo(STANDARD_PAGE_SIZES.A4[1], 2);
    expect(doc.getPages()[1].getSize().height).toBeCloseTo(STANDARD_PAGE_SIZES.A4[1], 2);

    // 未配置目标尺寸/裁切时给出明确错误
    const bad = normalizePdfPipelineRecipe({ name: 'bad', steps: [{ type: 'normalize-page-size', enabled: true }] });
    await expect(runPdfRecipe({ inputPaths: [a], outputPath: path.join(tmp, 'bad.pdf'), recipe: bad! }))
      .rejects.toThrow(/请指定目标纸张尺寸或裁切边距/);
  });

  test('UI 面板与命令面板接入书签编辑和尺寸统一入口', () => {
    const root = path.resolve(__dirname, '..');
    const menu = fs.readFileSync(path.join(root, 'src/renderer/components/pdf-tools/types.ts'), 'utf-8');
    expect(menu).toContain("value: 'bookmarks'");
    expect(menu).toContain("value: 'normalize'");
    const registry = fs.readFileSync(path.join(root, 'src/renderer/components/command-registry.ts'), 'utf-8');
    expect(registry).toContain("tab: 'bookmarks'");
    expect(registry).toContain("tab: 'normalize'");
    const view = fs.readFileSync(path.join(root, 'src/renderer/components/PdfToolboxView.tsx'), 'utf-8')
      + '\n' + fs.readFileSync(path.join(root, 'src/renderer/components/pdf-tools/usePdfToolboxState.ts'), 'utf-8');
    expect(view).toContain('BookmarksPanel');
    expect(view).toContain('PageNormalizePanel');
    expect(view).toContain('autoBookmarks');
    const bookmarksPanel = fs.readFileSync(path.join(root, 'src/renderer/components/pdf-tools/BookmarksPanel.tsx'), 'utf-8');
    expect(bookmarksPanel).toContain('pdfBookmarksImportMd');
    expect(bookmarksPanel).toContain('pdfBookmarksExportMd');
    expect(bookmarksPanel).toContain('depth < 3');
    const normalizePanel = fs.readFileSync(path.join(root, 'src/renderer/components/pdf-tools/PageNormalizePanel.tsx'), 'utf-8');
    expect(normalizePanel).toContain('pdfNormalizeCropEnable');
    expect(normalizePanel).toContain('pdfNormalizeApplyOdd');
    const merge = fs.readFileSync(path.join(root, 'src/renderer/components/pdf-tools/MergePanel.tsx'), 'utf-8');
    expect(merge).toContain('pdfMergeAutoBookmarks');
  });
});
