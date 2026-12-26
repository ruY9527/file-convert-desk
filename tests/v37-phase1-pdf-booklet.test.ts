import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  BOOKLET_SHEET_SIZES,
  DEFAULT_SPLIT_RATIO,
  SPLIT_RATIO_MAX,
  SPLIT_RATIO_MIN,
  computeBookletPaddedCount,
  computeBookletSheets,
  computeSpreadSegments,
  getVisiblePageSize,
  imposeBooklet,
  normalizeRotation,
  splitPdfSpreads,
  validateBookletOptions,
  validateSplitRatio
} from '../src/converter/pdf-booklet';
import { translate } from '../src/i18n';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PDFDocument, degrees } = require('pdf-lib') as typeof import('pdf-lib');

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v37p1-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function makePdf(
  filePath: string,
  pages: Array<{ width?: number; height?: number; rotation?: number }> = [{ }]
): Promise<void> {
  const doc = await PDFDocument.create();
  for (const spec of pages) {
    const page = doc.addPage([spec.width ?? 600, spec.height ?? 800]);
    if (spec.rotation) page.setRotation(degrees(spec.rotation));
  }
  fs.writeFileSync(filePath, await doc.save());
}

async function readSizes(filePath: string): Promise<Array<{ width: number; height: number }>> {
  const doc = await PDFDocument.load(fs.readFileSync(filePath));
  return doc.getPages().map(p => {
    const s = p.getSize();
    return { width: Math.round(s.width * 100) / 100, height: Math.round(s.height * 100) / 100 };
  });
}

describe('v3.7 阶段 1：PDF 双页对开切分 & 骑马钉小册子拼版', () => {
  test('中缝比例默认 0.5，越界或非数值抛出中文错误', () => {
    expect(validateSplitRatio(undefined)).toBe(DEFAULT_SPLIT_RATIO);
    expect(validateSplitRatio(SPLIT_RATIO_MIN)).toBe(0.35);
    expect(validateSplitRatio(SPLIT_RATIO_MAX)).toBe(0.65);
    expect(() => validateSplitRatio(0.34)).toThrow(/中缝比例需在 0.35~0.65 之间/);
    expect(() => validateSplitRatio(0.66)).toThrow(/中缝比例/);
    expect(() => validateSplitRatio(Number.NaN)).toThrow(/中缝比例/);
  });

  test('computeSpreadSegments 横向切分：LTR / RTL 顺序与左右裁剪框正确', () => {
    const sizes = [{ width: 600, height: 800 }];
    const ltr = computeSpreadSegments(sizes, { direction: 'horizontal', splitRatio: 0.5 });
    expect(ltr).toHaveLength(2);
    expect(ltr[0]).toEqual({ order: 0, pageNumber: 1, single: false, box: { left: 0, bottom: 0, right: 300, top: 800 } });
    expect(ltr[1]).toEqual({ order: 1, pageNumber: 1, single: false, box: { left: 300, bottom: 0, right: 600, top: 800 } });

    const rtl = computeSpreadSegments(sizes, { direction: 'horizontal', splitRatio: 0.4, readingOrder: 'rtl' });
    expect(rtl[0].box).toEqual({ left: 240, bottom: 0, right: 600, top: 800 });
    expect(rtl[1].box).toEqual({ left: 0, bottom: 0, right: 240, top: 800 });
  });

  test('computeSpreadSegments 垂直切分：上侧占 ratio，LTR / RTL 顺序正确', () => {
    const sizes = [{ width: 600, height: 800 }];
    const ltr = computeSpreadSegments(sizes, { direction: 'vertical', splitRatio: 0.5 });
    expect(ltr[0].box).toEqual({ left: 0, bottom: 400, right: 600, top: 800 });
    expect(ltr[1].box).toEqual({ left: 0, bottom: 0, right: 600, top: 400 });

    const rtl = computeSpreadSegments(sizes, { direction: 'vertical', splitRatio: 0.6, readingOrder: 'rtl' });
    // ratio 0.6 → 上侧 480pt，splitY = 320
    expect(rtl[0].box).toEqual({ left: 0, bottom: 0, right: 600, top: 320 });
    expect(rtl[1].box).toEqual({ left: 0, bottom: 320, right: 600, top: 800 });
  });

  test('保留首/尾单页：封面封底整页不切分，中间页仍切为两段', () => {
    const sizes = [
      { width: 600, height: 800 },
      { width: 500, height: 700 },
      { width: 600, height: 800 }
    ];
    const segments = computeSpreadSegments(sizes, { keepFirstSingle: true, keepLastSingle: true });
    expect(segments).toHaveLength(4);
    expect(segments[0]).toEqual({ order: 0, pageNumber: 1, single: true, box: { left: 0, bottom: 0, right: 600, top: 800 } });
    expect(segments[1]).toMatchObject({ order: 1, pageNumber: 2, single: false });
    expect(segments[2]).toMatchObject({ order: 2, pageNumber: 2, single: false });
    expect(segments[3]).toEqual({ order: 3, pageNumber: 3, single: true, box: { left: 0, bottom: 0, right: 600, top: 800 } });

    // 单页 PDF 同时保留首尾 → 只有一张整页
    const single = computeSpreadSegments([{ width: 300, height: 400 }], { keepFirstSingle: true, keepLastSingle: true });
    expect(single).toHaveLength(1);
    expect(single[0].single).toBe(true);
  });

  test('computeSpreadSegments 对空输入、非法方向/阅读序、异常尺寸抛出中文错误', () => {
    expect(() => computeSpreadSegments([])).toThrow(/没有可处理的页面/);
    expect(() => computeSpreadSegments([{ width: 0, height: 800 }])).toThrow(/尺寸异常/);
    expect(() => computeSpreadSegments([{ width: 600, height: 800 }], { direction: 'diagonal' as never })).toThrow(/切分方向/);
    expect(() => computeSpreadSegments([{ width: 600, height: 800 }], { readingOrder: 'ttb' as never })).toThrow(/阅读顺序/);
  });

  test('normalizeRotation / getVisiblePageSize 归一化任意角度并交换旋转宽高', () => {
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(89)).toBe(90);
    expect(normalizeRotation(Number.NaN)).toBe(0);
    expect(getVisiblePageSize(600, 800, 0)).toEqual([600, 800]);
    expect(getVisiblePageSize(600, 800, 90)).toEqual([800, 600]);
    expect(getVisiblePageSize(600, 800, 180)).toEqual([600, 800]);
    expect(getVisiblePageSize(600, 800, 270)).toEqual([800, 600]);
  });

  test('computeBookletPaddedCount 补齐至 4 的倍数', () => {
    expect(computeBookletPaddedCount(1)).toBe(4);
    expect(computeBookletPaddedCount(4)).toBe(4);
    expect(computeBookletPaddedCount(5)).toBe(8);
    expect(computeBookletPaddedCount(8)).toBe(8);
    expect(computeBookletPaddedCount(9)).toBe(12);
    expect(() => computeBookletPaddedCount(0)).toThrow(/没有可处理的页面/);
    expect(() => computeBookletPaddedCount(-3)).toThrow(/没有可处理的页面/);
    expect(() => computeBookletPaddedCount(2.5)).toThrow(/没有可处理的页面/);
  });

  test('computeBookletSheets 左侧装订标准序与右侧装订镜像序', () => {
    expect(computeBookletSheets(8, 'left')).toEqual([
      { left: 8, right: 1 },
      { left: 2, right: 7 },
      { left: 6, right: 3 },
      { left: 4, right: 5 }
    ]);
    expect(computeBookletSheets(8, 'right')).toEqual([
      { left: 1, right: 8 },
      { left: 7, right: 2 },
      { left: 3, right: 6 },
      { left: 5, right: 4 }
    ]);
    // 4 页正好 1 张纸（正反两面）
    expect(computeBookletSheets(4, 'left')).toEqual([
      { left: 4, right: 1 },
      { left: 2, right: 3 }
    ]);
    // 5 页补齐 8 页：超出原页数的槽位为 null 空白
    expect(computeBookletSheets(5, 'left')).toEqual([
      { left: null, right: 1 },
      { left: 2, right: null },
      { left: null, right: 3 },
      { left: 4, right: 5 }
    ]);
    expect(() => computeBookletSheets(8, 'top' as never)).toThrow(/装订边/);
    expect(() => computeBookletSheets(0, 'left')).toThrow(/没有可处理的页面/);
  });

  test('splitPdfSpreads 端到端：横向切分输出页数与尺寸正确', async () => {
    const input = path.join(tmp, 'spread.pdf');
    const output = path.join(tmp, 'out', 'split.pdf');
    await makePdf(input, [{ width: 600, height: 800 }, { width: 600, height: 800 }]);
    await splitPdfSpreads({ inputPath: input, outputPath: output, direction: 'horizontal', splitRatio: 0.4 });
    const sizes = await readSizes(output);
    expect(sizes).toEqual([
      { width: 240, height: 800 },
      { width: 360, height: 800 },
      { width: 240, height: 800 },
      { width: 360, height: 800 }
    ]);
  });

  test('splitPdfSpreads 端到端：垂直切分 + 保留首尾单页 + RTL', async () => {
    const input = path.join(tmp, 'spread2.pdf');
    const output = path.join(tmp, 'split2.pdf');
    await makePdf(input, [
      { width: 600, height: 800 },
      { width: 600, height: 800 },
      { width: 600, height: 800 }
    ]);
    await splitPdfSpreads({
      inputPath: input, outputPath: output,
      direction: 'vertical', splitRatio: 0.5, readingOrder: 'rtl',
      keepFirstSingle: true, keepLastSingle: true
    });
    const sizes = await readSizes(output);
    expect(sizes).toEqual([
      { width: 600, height: 800 },
      { width: 600, height: 400 },
      { width: 600, height: 400 },
      { width: 600, height: 800 }
    ]);
  });

  test('splitPdfSpreads 旋转页先归一化为正立页面再切分', async () => {
    const input = path.join(tmp, 'rotated.pdf');
    const output = path.join(tmp, 'rotated-out.pdf');
    await makePdf(input, [{ width: 600, height: 800, rotation: 90 }]);
    await splitPdfSpreads({ inputPath: input, outputPath: output, direction: 'horizontal', splitRatio: 0.5 });
    const sizes = await readSizes(output);
    // 原页 600×800 旋转 90° 后可视 800×600，从中缝切成两张 400×600
    expect(sizes).toEqual([
      { width: 400, height: 600 },
      { width: 400, height: 600 }
    ]);
  });

  test('imposeBooklet 端到端：自动补齐页数并输出 M/2 张横向双页纸', async () => {
    const input = path.join(tmp, 'booklet-src.pdf');
    await makePdf(input, [
      { width: 300, height: 400 },
      { width: 300, height: 400 },
      { width: 300, height: 400 },
      { width: 300, height: 400 },
      { width: 300, height: 400 }
    ]);

    const outA4 = path.join(tmp, 'booklet-a4.pdf');
    await imposeBooklet({ inputPath: input, outputPath: outA4, sheetSize: 'A4', binding: 'left' });
    const a4Sizes = await readSizes(outA4);
    expect(a4Sizes).toHaveLength(4); // 5 页补齐到 8 页 → 8/2 = 4 张
    for (const s of a4Sizes) {
      expect(s).toEqual({
        width: Math.round(BOOKLET_SHEET_SIZES.A4[0] * 100) / 100,
        height: Math.round(BOOKLET_SHEET_SIZES.A4[1] * 100) / 100
      });
    }

    const outLetter = path.join(tmp, 'booklet-letter.pdf');
    await imposeBooklet({ inputPath: input, outputPath: outLetter, sheetSize: 'Letter', binding: 'right' });
    const letterSizes = await readSizes(outLetter);
    expect(letterSizes).toHaveLength(4);
    for (const s of letterSizes) {
      expect(s).toEqual({ width: 792, height: 612 });
    }
  });

  test('validateBookletOptions 校验输出路径、纸张与装订边', () => {
    expect(validateBookletOptions({ inputPath: 'a.pdf', outputPath: 'b.pdf' }))
      .toEqual({ sheetSize: 'A4', binding: 'left' });
    expect(() => validateBookletOptions(null as never)).toThrow(/缺少小册子拼版参数/);
    expect(() => validateBookletOptions({ inputPath: 'a.pdf', outputPath: '  ' })).toThrow(/缺少输出路径/);
    expect(() => validateBookletOptions({ inputPath: 'a.pdf', outputPath: 'b.pdf', sheetSize: 'A3' as never }))
      .toThrow(/仅支持 A4 或 Letter/);
    expect(() => validateBookletOptions({ inputPath: 'a.pdf', outputPath: 'b.pdf', binding: 'top' as never }))
      .toThrow(/装订边仅支持/);
  });

  test('输入文件缺失或损坏时给出中文错误提示', async () => {
    const missingOut = path.join(tmp, 'x.pdf');
    await expect(splitPdfSpreads({ inputPath: path.join(tmp, 'nope.pdf'), outputPath: missingOut }))
      .rejects.toThrow(/找不到文件/);
    const bad = path.join(tmp, 'bad.pdf');
    fs.writeFileSync(bad, 'this is not a pdf');
    await expect(splitPdfSpreads({ inputPath: bad, outputPath: missingOut }))
      .rejects.toThrow(/不是有效的 PDF 或已损坏/);
    await expect(imposeBooklet({ inputPath: bad, outputPath: missingOut }))
      .rejects.toThrow(/不是有效的 PDF 或已损坏/);
    await expect(splitPdfSpreads({ inputPath: bad, outputPath: '' } as never))
      .rejects.toThrow(/缺少输出路径/);
  });

  test('IPC / preload / 类型声明 / 命令面板 / 面板组件与 i18n 联动完整', () => {
    const ipc = read('src/main/ipc/pdf-ipc.ts');
    expect(ipc).toContain("ipcMain.handle('pdf-split-spread'");
    expect(ipc).toContain("ipcMain.handle('pdf-booklet'");
    expect(ipc).toContain('splitPdfSpreads');
    expect(ipc).toContain('imposeBooklet');

    const preload = read('src/main/preload.ts');
    expect(preload).toContain('pdfSplitSpread');
    expect(preload).toContain('pdfBooklet');
    expect(preload).toContain("ipcRenderer.invoke('pdf-split-spread'");
    expect(preload).toContain("ipcRenderer.invoke('pdf-booklet'");

    const dts = read('src/renderer/electron.d.ts');
    expect(dts).toContain('pdfSplitSpread(');
    expect(dts).toContain('pdfBooklet(');

    const types = read('src/renderer/components/pdf-tools/types.ts');
    expect(types).toContain("'booklet'");
    expect(types).toContain("'pdfBookletTab'");

    const panel = read('src/renderer/components/pdf-tools/BookletPanel.tsx');
    expect(panel).toContain('ToolPanelShell');
    expect(panel).toContain('FilePickerRow');
    expect(panel).toContain('pdfBookletRun');
    expect(panel).toContain('handleBooklet');

    const toolbox = read('src/renderer/components/PdfToolboxView.tsx') + '\n' + read('src/renderer/components/pdf-tools/usePdfToolboxState.ts');
    expect(toolbox).toContain("case 'booklet'");
    expect(toolbox).toContain('handleBooklet');
    expect(toolbox).toContain('pdfSplitSpread');
    expect(toolbox).toContain('pdfBooklet(');

    const palette = read('src/renderer/components/command-registry.ts');
    expect(palette).toContain("tab: 'booklet'");
    expect(palette).toContain("labelKey: 'pdfBookletTab'");

    // 修复后的 CSS 不再出现 JS 写法的 maxWidth 属性
    const css = read('src/renderer/styles/components.css');
    expect(css).not.toContain('maxWidth:');
    expect(css).toContain('max-width: 94vw;');

    // 四语言包全部新增键均非空
    const keys = [
      'pdfBookletTab', 'toolDescBooklet', 'pdfBookletRun', 'pdfBookletModeSplit', 'pdfBookletModeImpose',
      'pdfBookletSplitHint', 'pdfBookletDirection', 'pdfBookletHorizontal', 'pdfBookletVertical',
      'pdfBookletReadingOrder', 'pdfBookletLtr', 'pdfBookletRtl', 'pdfBookletRatio',
      'pdfBookletKeepFirst', 'pdfBookletKeepLast', 'pdfBookletImposeHint', 'pdfBookletSheetSize',
      'pdfBookletBinding', 'pdfBookletBindingLeft', 'pdfBookletBindingRight'
    ] as const;
    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const) {
      for (const key of keys) {
        expect(translate(locale, key).trim().length).toBeGreaterThan(0);
      }
    }
  });
});
