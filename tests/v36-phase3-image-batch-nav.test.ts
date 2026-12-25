import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createCanvas } from '@napi-rs/canvas';
import { computeResizedDimensions, processImageBatch } from '../src/converter/image-batch';

describe('v3.6 Phase 3: Batch Image Processing & EXIF Stripping', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v36-p3-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('computeResizedDimensions 保持等比缩放', () => {
    expect(computeResizedDimensions(1000, 500, { maxWidth: 500 })).toEqual({ width: 500, height: 250 });
    expect(computeResizedDimensions(1000, 500, { maxHeight: 200 })).toEqual({ width: 400, height: 200 });
    expect(computeResizedDimensions(400, 200, { scalePercent: 50 })).toEqual({ width: 200, height: 100 });
  });

  test('processImageBatch 支持缩放、转格式、文字水印与不覆盖原图保护', async () => {
    const srcPath = path.join(tmpDir, 'photo.png');
    const canvas = createCanvas(300, 200);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#336699';
    ctx.fillRect(0, 0, 300, 200);
    fs.writeFileSync(srcPath, canvas.toBuffer('image/png'));

    // 输出到同一目录时，不能原地覆盖源图
    const sameDirRes = await processImageBatch({
      inputPaths: [srcPath],
      outputDir: tmpDir,
      targetFormat: 'png',
      maxWidth: 150,
      watermark: { text: 'CONFIDENTIAL', position: 'bottom-right' }
    });
    expect(sameDirRes.succeeded.length).toBe(1);
    expect(sameDirRes.succeeded[0].outputPath).not.toBe(path.resolve(srcPath));
    expect(sameDirRes.succeeded[0].width).toBe(150);
    expect(sameDirRes.succeeded[0].height).toBe(100);

    // 输出到独立目录并转为 JPG
    const outDir = path.join(tmpDir, 'out');
    const jpgRes = await processImageBatch({
      inputPaths: [srcPath],
      outputDir: outDir,
      targetFormat: 'jpg',
      quality: 80,
      stripExif: true
    });
    expect(jpgRes.succeeded.length).toBe(1);
    expect(jpgRes.succeeded[0].outputPath.endsWith('.jpg')).toBe(true);
    expect(fs.existsSync(jpgRes.succeeded[0].outputPath)).toBe(true);
  });
});
