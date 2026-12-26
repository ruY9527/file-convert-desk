import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import { applyPdfSeamStamp } from '../src/converter/pdf-seam-stamp';
import { exportTableSummary, summarizeTable } from '../src/converter/table-summary';
import { inferSchema, validateFilesAgainstSchema } from '../src/converter/schema-validator';
import { applyFilenameLintFixes, buildFilenameLintFixPlan, lintDirectoryFilenames } from '../src/converter/filename-lint';
import { getSendToActions } from '../src/renderer/utils/send-to';
import { buildCommandRegistry } from '../src/renderer/components/command-registry';
import { executeWorkflow, upsertWorkflow } from '../src/main/workflow-store';
import { handleMcpRequest, MCP_TOOLS } from '../src/main/mcp-server';
import { runCli } from '../src/cli';
import zhCN from '../src/i18n/zh-CN';

async function createSamplePdf(filePath: string, pages = 3): Promise<void> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) {
    doc.addPage([400, 600]);
  }
  fs.writeFileSync(filePath, await doc.save());
}

async function createSampleStampPng(filePath: string): Promise<void> {
  const canvasPkg = await import('@napi-rs/canvas');
  const canvas = canvasPkg.createCanvas(60, 60);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#cc0000';
  ctx.fillRect(0, 0, 60, 60);
  fs.writeFileSync(filePath, canvas.toBuffer('image/png'));
}

describe('v5.2.0 全端闭环、工具箱提效与自动化生态回归测试', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v52-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('PDF 骑缝章支持左边缘、跳过首尾页及 fcd pdf seam-stamp CLI', async () => {
    const pdfPath = path.join(tmpDir, 'contract.pdf');
    const stampPath = path.join(tmpDir, 'seal.png');
    const out1 = path.join(tmpDir, 'out-left.pdf');
    const out2 = path.join(tmpDir, 'out-cli.pdf');
    await createSamplePdf(pdfPath, 4);
    await createSampleStampPng(stampPath);

    const res = await applyPdfSeamStamp({
      inputPath: pdfPath,
      stampImagePath: stampPath,
      outputPath: out1,
      edge: 'left',
      skipFirstPage: true,
      skipLastPage: true
    });
    expect(res.totalPages).toBe(4);
    expect(res.stampedPages).toBe(2);
    expect(fs.existsSync(out1)).toBe(true);

    const cli = await runCli(['pdf', 'seam-stamp', pdfPath, '--stamp', stampPath, '-o', out2, '--skip-first', '--json'], { userDataDir: tmpDir });
    expect(cli.exitCode).toBe(0);
    expect(JSON.parse(cli.stdout).stampedPages).toBe(3);
  });

  test('表格分组汇总支持导出 MD / CSV（防公式注入）/ XLSX 且拒绝覆盖源文件', () => {
    const csvPath = path.join(tmpDir, 'sales.csv');
    fs.writeFileSync(csvPath, 'Dept,Amount\n@ADMIN,100\n@ADMIN,50\nR&D,200\n', 'utf-8');
    const summary = summarizeTable(csvPath, 'Dept', 'Amount');
    expect(summary.groups).toHaveLength(2);

    expect(() => exportTableSummary(summary, csvPath, 'csv')).toThrow(/拒绝覆盖/);

    const outCsv = path.join(tmpDir, 'summary.csv');
    const outXlsx = path.join(tmpDir, 'summary.xlsx');
    exportTableSummary(summary, outCsv, 'csv');
    exportTableSummary(summary, outXlsx, 'xlsx');
    const csvText = fs.readFileSync(outCsv, 'utf-8');
    expect(csvText).toContain("'@ADMIN");
    expect(fs.existsSync(outXlsx)).toBe(true);
  });

  test('Schema 推断支持数组多元素合并可选字段并批量校验文件', () => {
    const schema = inferSchema([
      { id: 1, name: 'a', note: 'x' },
      { id: 2, name: 'b' }
    ]);
    expect(schema.type).toBe('array');
    expect(schema.items?.required).toEqual(['id', 'name']);

    const okFile = path.join(tmpDir, 'ok.json');
    const badFile = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(okFile, JSON.stringify([{ id: 3, name: 'c' }]), 'utf-8');
    fs.writeFileSync(badFile, JSON.stringify([{ id: 'wrong', name: 'd' }]), 'utf-8');
    const batch = validateFilesAgainstSchema([okFile, badFile], schema);
    expect(batch.totalFiles).toBe(2);
    expect(batch.validFiles).toBe(1);
    expect(batch.invalidFiles).toBe(1);
  });

  test('文件名体检生成修复计划并安全两阶段重命名', () => {
    const badFile = path.join(tmpDir, 'report .txt');
    // 在部分 Windows 文件系统尾随空格可能被裁剪，改用可控测试名测试 plan 与 apply 逻辑
    fs.writeFileSync(badFile, 'ok', 'utf-8');
    const plan = buildFilenameLintFixPlan({
      rootDir: tmpDir,
      scannedCount: 1,
      issueCount: 1,
      issues: [{
        filePath: path.join(tmpDir, 'bad:name.txt'),
        fileName: 'bad:name.txt',
        code: 'illegal-char',
        message: 'illegal',
        suggestedName: 'bad_name.txt'
      }]
    });
    expect(plan.fixable).toHaveLength(1);
    expect(plan.fixable[0].newName).toBe('bad_name.txt');

    const srcReal = path.join(tmpDir, 'a.txt');
    const dstReal = path.join(tmpDir, 'b.txt');
    fs.writeFileSync(srcReal, 'hello', 'utf-8');
    const applied = applyFilenameLintFixes([{
      fromPath: srcReal,
      toPath: dstReal,
      oldName: 'a.txt',
      newName: 'b.txt',
      reason: 'test'
    }]);
    expect(applied.renamed).toHaveLength(1);
    expect(fs.existsSync(dstReal)).toBe(true);
    expect(lintDirectoryFilenames(tmpDir).scannedCount).toBeGreaterThanOrEqual(1);
  });

  test('命令面板与 SendToMenu 已全量同步 v5.0~v5.2 工具入口', () => {
    const noop = () => {};
    const cmds = buildCommandRegistry({
      t: ((k: keyof typeof zhCN) => zhCN[k]) as never,
      resolvedTheme: 'light',
      queuePaused: false,
      historyEntries: [],
      presets: [],
      recipes: [],
      onRunRecipe: noop,
      onAddFiles: noop,
      onAddFolder: noop,
      onClipboardPaste: noop,
      onOpenTaskCenter: noop,
      onOpenRedact: noop,
      onToggleTheme: noop,
      onOpenHelp: noop,
      onOpenDocs: noop,
      onOpenWhatsNew: noop,
      onToggleSidebar: noop,
      onOpenAutomation: noop,
      onPdfSubTab: noop,
      onDocToolsTab: noop,
      onQueuePause: noop,
      onQueueResume: noop,
      onQueueCancelPending: noop,
      onQueueClearFinished: noop,
      onSettingsTab: noop,
      onOpenRecentFile: noop,
      onApplyPreset: noop
    });
    const ids = new Set(cmds.map(c => c.id));
    expect(ids.has('pdf.seam-stamp')).toBe(true);
    expect(ids.has('pdf.cover-toc')).toBe(true);
    expect(ids.has('pdf.analyzer')).toBe(true);
    expect(ids.has('pdf.side-by-side')).toBe(true);
    expect(ids.has('docs.delivery')).toBe(true);
    expect(ids.has('docs.slides')).toBe(true);

    expect(getSendToActions('a.pdf').some(a => a.id === 'pdf.seamStamp')).toBe(true);
    expect(getSendToActions('a.pdf').some(a => a.id === 'pdf.sideBySideLeft')).toBe(true);
    expect(getSendToActions('a.md').some(a => a.id === 'docs.slides')).toBe(true);
    expect(getSendToActions('a.yaml').some(a => a.id === 'docs.datasite')).toBe(true);
  });

  test('Workflow Studio v2 支持 preflight-fix 与 delivery-package 端到端节点', async () => {
    const csvPath = path.join(tmpDir, 'data.csv');
    const outDir = path.join(tmpDir, 'out');
    fs.writeFileSync(csvPath, 'name,val\n=evil,1\n', 'utf-8');

    upsertWorkflow(tmpDir, {
      id: 'wf-v52',
      name: 'DeliveryPipeline',
      presetId: 'academic-pdf',
      steps: [
        { id: 's1', kind: 'preflight-fix', enabled: true },
        { id: 's2', kind: 'delivery-package', enabled: true }
      ]
    });

    const res = await executeWorkflow({
      userDataDir: tmpDir,
      workflowIdOrName: 'wf-v52',
      inputPaths: [csvPath],
      outputDir: outDir
    });
    expect(res.errors).toEqual([]);
    expect(res.deliveryZipPath).toBeDefined();
    expect(fs.existsSync(res.deliveryZipPath!)).toBe(true);
    expect(res.stepResults.map(s => s.status)).toEqual(['completed', 'completed']);
  });

  test('MCP Server 扩展至 25 工具并严格校验 allowedDirs 白名单', async () => {
    expect(MCP_TOOLS).toHaveLength(25);
    const allowedDir = path.join(tmpDir, 'allowed');
    fs.mkdirSync(allowedDir, { recursive: true });
    const pdfPath = path.join(allowedDir, 'doc.pdf');
    await createSamplePdf(pdfPath, 2);

    const deps = {
      userDataDir: tmpDir,
      isEnabled: () => true,
      getAllowedDirs: () => [allowedDir]
    };

    const okRes = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'analyze_pdf', arguments: { inputPath: pdfPath } }
    }, deps);
    expect((okRes?.result as { isError?: boolean })?.isError).toBe(false);

    const blockedRes = await handleMcpRequest({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'lint_filenames', arguments: { rootDir: tmpDir } }
    }, deps);
    expect((blockedRes?.result as { isError?: boolean })?.isError).toBe(true);
  });
});
