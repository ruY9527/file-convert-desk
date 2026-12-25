import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import { buildDeliveryPackage } from '../src/converter/delivery-packager';
import { maskCellValue, maskTableColumns, profileTable } from '../src/converter/table-privacy';

describe('v4.8 Phase 3: Delivery Packager & Table Privacy', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v48-p3-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('Delivery Packager 生成含 SHA256SUMS / MANIFEST / INDEX / 合规报告的交付 ZIP', async () => {
    const f1 = path.join(tmpDir, 'notes.txt');
    fs.writeFileSync(f1, 'clean delivery document\n', 'utf-8');
    const outZip = path.join(tmpDir, 'delivery.zip');

    const res = await buildDeliveryPackage({
      inputPaths: [f1],
      outputZipPath: outZip,
      packageName: 'ClientHandoff',
      includePreflightReport: true
    });

    expect(res.manifest.fileCount).toBe(1);
    const zip = await JSZip.loadAsync(fs.readFileSync(outZip));
    expect(zip.file('notes.txt')).toBeTruthy();
    expect(zip.file('SHA256SUMS.txt')).toBeTruthy();
    expect(zip.file('MANIFEST.json')).toBeTruthy();
    expect(zip.file('INDEX.md')).toBeTruthy();
    expect(zip.file('preflight-report.md')).toBeTruthy();
    expect(zip.file('preflight-report.html')).toBeTruthy();
  });

  test('Table Privacy 准确推断字段画像并按列匿名化脱敏', () => {
    expect(maskCellValue('13800138000', 'phone')).toBe('138****8000');
    expect(maskCellValue('alice@example.com', 'email')).toBe('a***@example.com');
    expect(maskCellValue('张三丰', 'mask')).toBe('张*丰');

    const src = path.join(tmpDir, 'users.csv');
    const dst = path.join(tmpDir, 'users-masked.csv');
    fs.writeFileSync(src, 'name,age,phone,email,secret\n张三丰,30,13800138000,alice@example.com,xyz\n李四,25,13900139000,,abc\n', 'utf-8');

    const profile = profileTable(src);
    expect(profile.rowCount).toBe(2);
    expect(profile.columns.find(c => c.name === 'age')?.inferredType).toBe('number');
    expect(profile.columns.find(c => c.name === 'email')?.nullCount).toBe(1);

    const masked = maskTableColumns({
      inputPath: src,
      outputPath: dst,
      rules: { phone: 'phone', email: 'email', name: 'mask', secret: 'drop' }
    });
    expect(masked.droppedColumns).toEqual(['secret']);
    const outText = fs.readFileSync(dst, 'utf-8');
    expect(outText).toContain('138****8000');
    expect(outText).toContain('a***@example.com');
    expect(outText).not.toContain('secret');
    expect(outText).not.toContain('13800138000');
  });
});
