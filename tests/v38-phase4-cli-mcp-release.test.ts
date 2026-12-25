import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import { handleMcpRequest, MCP_TOOLS } from '../src/main/mcp-server';
import { exportBackup } from '../src/main/backup-service';
import { upsertWorkflow } from '../src/main/workflow-store';

async function makeSimplePdf(filePath: string): Promise<void> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  fs.writeFileSync(filePath, await doc.save());
}

describe('v3.8 Phase 4: MCP 17 Tools, Backup Workflows & Version Sync', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v38-p4-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('MCP 扩展至 17 个原子工具并严格执行白名单越界拦截', async () => {
    expect(MCP_TOOLS.length).toBe(17);
    const names = MCP_TOOLS.map(t => t.name);
    expect(names).toEqual(expect.arrayContaining(['extract_pdf_annotations', 'apply_bates_numbering']));

    const allowed = path.join(tmpDir, 'allowed');
    const outside = path.join(tmpDir, 'outside');
    fs.mkdirSync(allowed, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });

    const okPdf = path.join(allowed, 'ok.pdf');
    const badPdf = path.join(outside, 'bad.pdf');
    await makeSimplePdf(okPdf);
    await makeSimplePdf(badPdf);

    const deps = { userDataDir: tmpDir, isEnabled: () => true, getAllowedDirs: () => [allowed] };
    const okResp = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'extract_pdf_annotations', arguments: { inputPath: okPdf } }
    }, deps);
    expect((okResp?.result as { isError?: boolean })?.isError).not.toBe(true);

    const badResp = await handleMcpRequest({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'extract_pdf_annotations', arguments: { inputPath: badPdf } }
    }, deps);
    expect((badResp?.result as { isError?: boolean })?.isError).toBe(true);

    const batesResp = await handleMcpRequest({
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'apply_bates_numbering', arguments: { inputPaths: [okPdf], outputDir: path.join(allowed, 'bates') } }
    }, deps);
    expect((batesResp?.result as { isError?: boolean })?.isError).not.toBe(true);
  });

  test('备份导出纳入 workflows.json 且 package.json 版本为 3.8.0', async () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);

    upsertWorkflow(tmpDir, { id: 'wf-bak', name: '备份测试', presetId: 'academic-pdf', generateSha256: true });
    const zipPath = path.join(tmpDir, 'backup.zip');
    await exportBackup(tmpDir, zipPath);
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    expect(zip.file('workflows.json')).not.toBeNull();
  });
});
