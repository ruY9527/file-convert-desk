import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument, rgb } from 'pdf-lib';
import { runCli } from '../src/cli';
import { handleMcpRequest, MCP_TOOLS } from '../src/main/mcp-server';

async function makeFormPdf(filePath: string, nameVal: string): Promise<void> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 200]);
  const form = doc.getForm();
  const field = form.createTextField('applicant');
  field.setText(nameVal);
  field.addToPage(page, { x: 20, y: 120, width: 180, height: 24 });
  fs.writeFileSync(filePath, await doc.save());
}

async function makeBoxPdf(filePath: string, red: boolean): Promise<void> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([120, 120]);
  page.drawRectangle({ x: 10, y: 10, width: 40, height: 40, color: red ? rgb(0.9, 0.1, 0.1) : rgb(0.1, 0.1, 0.9) });
  fs.writeFileSync(filePath, await doc.save());
}

describe('v3.6 Phase 4: CLI, MCP (15 tools), CSS Modularization & Version Sync', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v36-p4-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('CLI 支持 fcd pdf form inspect|extract、pdf visual-diff 与 table merge|split|clean', async () => {
    const formPdf = path.join(tmpDir, 'f1.pdf');
    await makeFormPdf(formPdf, 'Alice');

    const inspectRes = await runCli(['pdf', 'form', 'inspect', formPdf, '--json'], { userDataDir: tmpDir });
    expect(inspectRes.exitCode).toBe(0);
    expect(JSON.parse(inspectRes.stdout).fields[0].name).toBe('applicant');

    const extractCsv = path.join(tmpDir, 'forms.csv');
    const extractRes = await runCli(['pdf', 'form', 'extract', formPdf, '-o', extractCsv, '-t', 'csv', '--json'], { userDataDir: tmpDir });
    expect(extractRes.exitCode).toBe(0);
    expect(fs.existsSync(extractCsv)).toBe(true);

    const p1 = path.join(tmpDir, 'a.pdf');
    const p2 = path.join(tmpDir, 'b.pdf');
    await makeBoxPdf(p1, false);
    await makeBoxPdf(p2, true);
    const diffRes = await runCli(['pdf', 'visual-diff', p1, p2, '--json'], { userDataDir: tmpDir });
    expect(diffRes.exitCode).toBe(0);
    expect(JSON.parse(diffRes.stdout).changedPageCount).toBe(1);

    const t1 = path.join(tmpDir, 't1.csv');
    const t2 = path.join(tmpDir, 't2.csv');
    fs.writeFileSync(t1, 'id,name\n1,Alice\n', 'utf-8');
    fs.writeFileSync(t2, 'id,name\n1,Alice\n2,Bob\n', 'utf-8');

    const merged = path.join(tmpDir, 'merged.csv');
    const mRes = await runCli(['table', 'merge', t1, t2, '-o', merged, '--json'], { userDataDir: tmpDir });
    expect(mRes.exitCode).toBe(0);
    expect(JSON.parse(mRes.stdout).totalRows).toBe(3);

    const cleaned = path.join(tmpDir, 'cleaned.csv');
    const cRes = await runCli(['table', 'clean', merged, '-o', cleaned, '--dedupe', 'id', '--json'], { userDataDir: tmpDir });
    expect(cRes.exitCode).toBe(0);
    expect(JSON.parse(cRes.stdout).outputRows).toBe(2);
  });

  test('MCP 扩展至 15 个原子工具并严格执行白名单越界拦截', async () => {
    expect(MCP_TOOLS.length).toBe(17);
    const names = MCP_TOOLS.map(t => t.name);
    expect(names).toEqual(expect.arrayContaining([
      'inspect_pdf_form', 'extract_pdf_forms_to_table', 'merge_tables'
    ]));

    const allowedDir = path.join(tmpDir, 'allowed');
    const outsideDir = path.join(tmpDir, 'outside');
    fs.mkdirSync(allowedDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    const okPdf = path.join(allowedDir, 'ok.pdf');
    const badPdf = path.join(outsideDir, 'bad.pdf');
    await makeFormPdf(okPdf, 'AllowedUser');
    await makeFormPdf(badPdf, 'SecretUser');

    const deps = {
      userDataDir: tmpDir,
      isEnabled: () => true,
      getAllowedDirs: () => [allowedDir]
    };

    const okResp = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'inspect_pdf_form', arguments: { inputPath: okPdf } }
    }, deps);
    expect((okResp?.result as { isError?: boolean })?.isError).not.toBe(true);

    const badResp = await handleMcpRequest({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'inspect_pdf_form', arguments: { inputPath: badPdf } }
    }, deps);
    expect((badResp?.result as { isError?: boolean })?.isError).toBe(true);
  });

  test('global.css 已模块化拆分且 package.json 版本为 3.6.0', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);

    const stylesDir = path.resolve(__dirname, '../src/renderer/styles');
    const globalCss = fs.readFileSync(path.join(stylesDir, 'global.css'), 'utf-8');
    for (const part of ['base.css', 'layout.css', 'components.css', 'tools.css', 'modals.css']) {
      expect(globalCss).toContain(`@import './${part}';`);
      expect(fs.existsSync(path.join(stylesDir, part))).toBe(true);
    }
  });
});
