import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { cleanTable, inspectTable, mergeTables, splitTable } from '../src/converter/table-workbench';

describe('v3.6 Phase 2: Offline Table Workbench', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v36-p2-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('mergeTables 支持纵向列头并集对齐（含来源列）与多 Sheet 合并', async () => {
    const f1 = path.join(tmpDir, 'jan.csv');
    const f2 = path.join(tmpDir, 'feb.csv');
    fs.writeFileSync(f1, 'name,dept\nAlice,Tech\nBob,HR\n', 'utf-8');
    fs.writeFileSync(f2, 'name,salary\nCarol,20000\n', 'utf-8');

    const verticalOut = path.join(tmpDir, 'merged.csv');
    const vRes = await mergeTables({
      inputPaths: [f1, f2],
      mode: 'vertical',
      outputPath: verticalOut,
      format: 'csv-utf8-bom',
      includeSourceColumn: true
    });

    expect(vRes.totalRows).toBe(3);
    expect(vRes.columns).toEqual(['_source_file', 'name', 'dept', 'salary']);
    const raw = fs.readFileSync(verticalOut, 'utf-8');
    expect(raw.startsWith('\uFEFF')).toBe(true);
    expect(raw).toContain('jan.csv');
    expect(raw).toContain('feb.csv');

    const sheetOut = path.join(tmpDir, 'sheets.xlsx');
    const sRes = await mergeTables({
      inputPaths: [f1, f2],
      mode: 'multi-sheet',
      outputPath: sheetOut
    });
    expect(sRes.sheetNames).toEqual(['jan', 'feb']);
    const inspected = await inspectTable(sheetOut, 'feb');
    expect(inspected.columns).toEqual(['name', 'salary']);
    expect(inspected.rowCount).toBe(1);
  });

  test('splitTable 支持按列值（含路径安全清洗）与按固定行数拆分及 ZIP 打包', async () => {
    const src = path.join(tmpDir, 'staff.csv');
    fs.writeFileSync(src, 'name,dept\nAlice,../Tech\nBob,HR\nCarol,../Tech\nDave,Finance\n', 'utf-8');

    const byColDir = path.join(tmpDir, 'by-col');
    const colRes = await splitTable({
      inputPath: src,
      mode: 'by-column',
      columnName: 'dept',
      outputDir: byColDir,
      format: 'csv-utf8-bom',
      packAsZip: true
    });
    expect(colRes.fileCount).toBe(3);
    expect(colRes.outputs.every(p => path.resolve(p).startsWith(path.resolve(byColDir)))).toBe(true);
    expect(colRes.zipPath && fs.existsSync(colRes.zipPath)).toBe(true);

    const byRowDir = path.join(tmpDir, 'by-row');
    const rowRes = await splitTable({
      inputPath: src,
      mode: 'by-rows',
      rowsPerFile: 2,
      outputDir: byRowDir,
      format: 'xlsx'
    });
    expect(rowRes.fileCount).toBe(2);
  });

  test('cleanTable 支持去空行、去首尾空格、按列去重、列筛选与防公式注入转义', async () => {
    const src = path.join(tmpDir, 'dirty.csv');
    fs.writeFileSync(src, 'id,name,note\n1, Alice ,ok\n,,\n1, Alice ,updated\n2,=HYPERLINK("x"),test\n', 'utf-8');

    const out = path.join(tmpDir, 'clean.csv');
    const res = await cleanTable({
      inputPath: src,
      outputPath: out,
      format: 'csv-utf8-bom',
      dedupeColumns: ['id'],
      dedupeKeep: 'last',
      removeEmptyRows: true,
      trimWhitespace: true,
      selectedColumns: ['id', 'name'],
      escapeFormulaInjection: true
    });

    expect(res.removedEmptyRows).toBe(1);
    expect(res.removedDuplicates).toBe(1);
    expect(res.outputRows).toBe(2);
    expect(res.columns).toEqual(['id', 'name']);

    const text = fs.readFileSync(out, 'utf-8');
    expect(text).toContain('1,Alice');
    expect(text).toContain("'=HYPERLINK");
    expect(text).not.toContain('note');
  });
});
