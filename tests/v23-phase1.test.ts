import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { computeImagePlacement, normalizeImagesToPdfOptions, imagesToPdf } from '../src/converter/image-to-pdf';
import { PRESET_CONFIG, computeSavedPercent, shouldKeepOriginal, compressPdf } from '../src/converter/pdf-compressor';
import { UserFacingError } from '../src/converter/errors';

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v23p1-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('v2.3 阶段 1：图片转 PDF 参数与布局', () => {
  test('归一化参数：非法值回退到安全默认', () => {
    const n = normalizeImagesToPdfOptions({ inputPaths: ['a.png'], outputPath: 'o.pdf', pageMode: 'foo' as any, margin: 'bar' as any, autoRotate: false, jpegQuality: 200 });
    expect(n.pageMode).toBe('fit-image');
    expect(n.margin).toBe('normal');
    expect(n.jpegQuality).toBe(100);
    expect(n.autoRotate).toBe(false);
  });

  test('空输入列出错', () => {
    expect(() => normalizeImagesToPdfOptions({ inputPaths: [], outputPath: 'o.pdf', pageMode: 'A4', margin: 'normal', autoRotate: true }))
      .toThrow(UserFacingError);
  });

  test('fit-image 按像素换算并留边距，不拉伸', () => {
    const p = computeImagePlacement(800, 600, { pageMode: 'fit-image', margin: 'normal', autoRotate: true });
    expect(p.drawWidth).toBeCloseTo(600);
    expect(p.drawHeight).toBeCloseTo(450);
    expect(p.x).toBe(36);
    expect(p.y).toBe(36);
    expect(p.pageWidth).toBeCloseTo(600 + 72);
  });

  test('A4 横图在 autoRotate 时自动切横向且等比居中', () => {
    const p = computeImagePlacement(1600, 900, { pageMode: 'A4', margin: 'narrow', autoRotate: true });
    expect(p.pageWidth).toBeGreaterThan(p.pageHeight);
    expect(p.drawWidth / p.drawHeight).toBeCloseTo(1600 / 900, 2);
    expect(p.x).toBeGreaterThanOrEqual(18);
    expect(p.y).toBeGreaterThanOrEqual(18);
  });

  test('A4 竖图在 autoRotate 时保持竖向', () => {
    const p = computeImagePlacement(900, 1600, { pageMode: 'A4', margin: 'none', autoRotate: true });
    expect(p.pageHeight).toBeGreaterThan(p.pageWidth);
    expect(p.drawWidth / p.drawHeight).toBeCloseTo(900 / 1600, 2);
  });

  test('不支持的图片扩展名报错', async () => {
    const bad = path.join(tmp, 'a.txt');
    fs.writeFileSync(bad, 'hello');
    await expect(imagesToPdf({ inputPaths: [bad], outputPath: path.join(tmp, 'o.pdf'), pageMode: 'A4', margin: 'normal', autoRotate: true }))
      .rejects.toThrow(UserFacingError);
  });
});

describe('v2.3 阶段 1：PDF 压缩保护', () => {
  test('三档预设参数递减', () => {
    expect(PRESET_CONFIG.light.scale).toBeGreaterThan(PRESET_CONFIG.balanced.scale);
    expect(PRESET_CONFIG.balanced.scale).toBeGreaterThan(PRESET_CONFIG.extreme.scale);
    expect(PRESET_CONFIG.light.jpegQuality).toBeGreaterThan(PRESET_CONFIG.extreme.jpegQuality);
  });

  test('体积百分比与回退判定', () => {
    expect(computeSavedPercent(1000, 200)).toBe(80);
    expect(computeSavedPercent(1000, 1200)).toBe(-20);
    expect(shouldKeepOriginal(1000, 1000)).toBe(true);
    expect(shouldKeepOriginal(1000, 1200)).toBe(true);
    expect(shouldKeepOriginal(1000, 800)).toBe(false);
  });

  test('损坏文件报错', async () => {
    const bad = path.join(tmp, 'broken.pdf');
    fs.writeFileSync(bad, '%PDF-1.4\nnot-a-real-pdf');
    await expect(compressPdf({ inputPath: bad, outputPath: path.join(tmp, 'out.pdf'), preset: 'balanced' }))
      .rejects.toThrow();
  });
});
