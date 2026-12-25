import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import {
  countFormulaInjectionCells,
  formatPreflightHtml,
  formatPreflightMarkdown,
  hasJpegExifMarker,
  runPreflightAudit
} from '../src/converter/preflight-audit';

describe('v4.0 Phase 1: Offline Pre-flight Compliance Audit', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v40-p1-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('检出敏感信息、CSV 公式注入、PDF 未展平表单与元数据，并导出报告', async () => {
    const csvPath = path.join(tmpDir, 'data.csv');
    fs.writeFileSync(csvPath, 'name,phone,calc\nAlice,13800138000,=SUM(A1:A2)\n', 'utf-8');
    expect(countFormulaInjectionCells('a,=CMD|x')).toBe(1);

    const pdfPath = path.join(tmpDir, 'form.pdf');
    const doc = await PDFDocument.create();
    doc.setAuthor('Secret Author');
    const page = doc.addPage([300, 200]);
    const form = doc.getForm();
    const field = form.createTextField('applicant');
    field.addToPage(page, { x: 20, y: 120, width: 150, height: 20 });
    fs.writeFileSync(pdfPath, await doc.save());

    const jpgPath = path.join(tmpDir, 'exif.jpg');
    const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0xff, 0xd9]);
    fs.writeFileSync(jpgPath, fakeJpg);
    expect(hasJpegExifMarker(fakeJpg)).toBe(true);

    const report = await runPreflightAudit([csvPath, pdfPath, jpgPath]);
    expect(report.totalFiles).toBe(3);
    expect(report.highCount).toBeGreaterThanOrEqual(2); // sensitive-data + pdf-unflattened-form
    expect(report.mediumCount).toBeGreaterThanOrEqual(3); // csv-formula + pdf-metadata + image-exif

    const md = formatPreflightMarkdown(report);
    expect(md).toContain('外发前合规与质量体检报告');
    expect(md).toContain('form.pdf');

    const html = formatPreflightHtml(report);
    expect(html).toContain('<table>');
  });
});
