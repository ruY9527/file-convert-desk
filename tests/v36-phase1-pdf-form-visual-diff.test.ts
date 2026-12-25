import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument, rgb } from 'pdf-lib';
import {
  batchFillPdfForm,
  escapeFormulaCell,
  extractPdfFormsToTable,
  fillPdfForm,
  inspectPdfForm
} from '../src/converter/pdf-form';
import { comparePdfsVisually, compareRgbaBuffers } from '../src/converter/pdf-visual-diff';

async function createSampleFormPdf(filePath: string): Promise<void> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const form = doc.getForm();

  const nameField = form.createTextField('name');
  nameField.setText('');
  nameField.addToPage(page, { x: 40, y: 220, width: 200, height: 24 });

  const deptField = form.createDropdown('dept');
  deptField.addOptions(['Engineering', 'Finance', 'HR']);
  deptField.addToPage(page, { x: 40, y: 170, width: 160, height: 24 });

  const agreeField = form.createCheckBox('agree');
  agreeField.addToPage(page, { x: 40, y: 120, width: 18, height: 18 });

  fs.writeFileSync(filePath, await doc.save());
}

async function createVisualPdf(filePath: string, withRedBox: boolean, extraPage = false): Promise<void> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  page.drawRectangle({ x: 20, y: 20, width: 60, height: 60, color: rgb(0.1, 0.2, 0.8) });
  if (withRedBox) {
    page.drawRectangle({ x: 110, y: 110, width: 60, height: 60, color: rgb(0.9, 0.1, 0.1) });
  }
  if (extraPage) {
    const p2 = doc.addPage([200, 200]);
    p2.drawRectangle({ x: 40, y: 40, width: 50, height: 50, color: rgb(0.2, 0.7, 0.2) });
  }
  fs.writeFileSync(filePath, await doc.save());
}

describe('v3.6 Phase 1: PDF Form & Visual PDF Diff', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v36-p1-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('inspectPdfForm / fillPdfForm / flatten 工作正常', async () => {
    const templatePath = path.join(tmpDir, 'template.pdf');
    await createSampleFormPdf(templatePath);

    const inspected = await inspectPdfForm(templatePath);
    expect(inspected.hasXfa).toBe(false);
    expect(inspected.fields.map(f => f.name)).toEqual(['name', 'dept', 'agree']);

    const filledPath = path.join(tmpDir, 'filled.pdf');
    const filled = await fillPdfForm(templatePath, filledPath, {
      name: 'Alice',
      dept: 'Engineering',
      agree: true,
      unknownField: 'ignored'
    }, { flatten: false });

    expect(filled.filledCount).toBe(3);
    expect(filled.skippedFields).toEqual(['unknownField']);
    expect(filled.flattened).toBe(false);

    const after = await inspectPdfForm(filledPath);
    expect(after.fields.find(f => f.name === 'name')?.value).toBe('Alice');
    expect(after.fields.find(f => f.name === 'dept')?.value).toBe('Engineering');
    expect(after.fields.find(f => f.name === 'agree')?.value).toBe(true);

    // Flatten 后不再包含可编辑字段
    const flatPath = path.join(tmpDir, 'flat.pdf');
    const flatRes = await fillPdfForm(templatePath, flatPath, { name: 'Bob', agree: '是' }, { flatten: true });
    expect(flatRes.flattened).toBe(true);
    const flatInspect = await inspectPdfForm(flatPath);
    expect(flatInspect.fields.length).toBe(0);
  });

  test('batchFillPdfForm 支持数据表批量填表、防路径穿越命名与 ZIP 打包，extractPdfFormsToTable 可汇总为 CSV/JSON', async () => {
    const templatePath = path.join(tmpDir, 'template.pdf');
    await createSampleFormPdf(templatePath);

    const dataPath = path.join(tmpDir, 'rows.json');
    fs.writeFileSync(dataPath, JSON.stringify([
      { name: '../evil/Alice', dept: 'Engineering', agree: 'true' },
      { name: '=CMD|Bob', dept: 'Finance', agree: 'false' }
    ]), 'utf-8');

    const outDir = path.join(tmpDir, 'batch-out');
    const batch = await batchFillPdfForm({
      templatePath,
      dataPath,
      outputDir: outDir,
      nameTemplate: '{{name}}-form',
      flatten: false,
      packAsZip: true
    });

    expect(batch.generated).toBe(2);
    expect(batch.outputs.every(p => path.resolve(p).startsWith(path.resolve(outDir)))).toBe(true);
    expect(batch.zipPath && fs.existsSync(batch.zipPath)).toBe(true);

    const csvOut = path.join(tmpDir, 'summary.csv');
    const extracted = await extractPdfFormsToTable({
      inputPaths: batch.outputs,
      outputPath: csvOut,
      format: 'csv',
      escapeFormulaInjection: true
    });
    expect(extracted.fileCount).toBe(2);
    expect(extracted.columns).toContain('name');
    const csvText = fs.readFileSync(csvOut, 'utf-8');
    expect(csvText.startsWith('\uFEFF')).toBe(true);
    expect(csvText).toContain("'=CMD|Bob");
    expect(escapeFormulaCell('=SUM(A1)')).toBe("'=SUM(A1)");
  });

  test('compareRgbaBuffers 与 comparePdfsVisually 准确识别像素差异、相同页与新增页并导出报告 PDF', async () => {
    // 纯函数像素测试
    const a = new Uint8ClampedArray([100, 100, 100, 255, 200, 200, 200, 255]);
    const b = new Uint8ClampedArray([100, 100, 100, 255, 10, 10, 10, 255]);
    const bufDiff = compareRgbaBuffers(a, 2, 1, b, 2, 1, 20);
    expect(bufDiff.changedPixels).toBe(1);
    expect(bufDiff.diffPercent).toBe(50);

    const leftPdf = path.join(tmpDir, 'left.pdf');
    const rightPdf = path.join(tmpDir, 'right.pdf');
    await createVisualPdf(leftPdf, false, false);
    await createVisualPdf(rightPdf, true, true);

    const reportPdf = path.join(tmpDir, 'report.pdf');
    const diffRes = await comparePdfsVisually({
      leftPath: leftPdf,
      rightPath: rightPdf,
      scale: 1,
      tolerance: 24,
      includePreviews: true,
      outputPdfPath: reportPdf,
      onlyChangedPages: true
    });

    expect(diffRes.leftPageCount).toBe(1);
    expect(diffRes.rightPageCount).toBe(2);
    expect(diffRes.changedPageCount).toBe(2);
    expect(diffRes.pages[0].status).toBe('changed');
    expect(diffRes.pages[0].diffPercent).toBeGreaterThan(0);
    expect(diffRes.pages[0].diffDataUrl?.startsWith('data:image/png;base64,')).toBe(true);
    expect(diffRes.pages[1].status).toBe('right-only');
    expect(fs.existsSync(reportPdf)).toBe(true);
  });
});
