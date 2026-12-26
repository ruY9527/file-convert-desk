import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runCli } from '../src/cli/index';
import { upsertWorkflow, loadWorkflows } from '../src/main/workflow-store';
import { MCP_TOOLS } from '../src/main/mcp-tools-schema';
import { handleMcpRequest } from '../src/main/mcp-server';

describe('v4.6 Phase 1 & 2: Workflow CLI export/import & MCP 20 tools', () => {
  let tmpDir: string;
  let dstDir: string;
  let allowDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v46-src-'));
    dstDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v46-dst-'));
    allowDir = path.join(tmpDir, 'allowed');
    fs.mkdirSync(allowDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(dstDir, { recursive: true, force: true });
  });

  test('fcd workflow export/import 支持 --json 往返一致', async () => {
    upsertWorkflow(tmpDir, {
      id: 'wf-cli-io',
      name: 'CLI 导出工作流',
      presetId: 'academic-pdf',
      steps: [{ id: 's1', kind: 'preflight', enabled: true, preflightPolicy: 'block-on-high' }]
    });
    const outFile = path.join(tmpDir, 'exported.fcd-workflow.json');
    const exp = await runCli(['workflow', 'export', 'wf-cli-io', '-o', outFile, '--json'], { userDataDir: tmpDir });
    expect(exp.exitCode).toBe(0);
    expect(fs.existsSync(outFile)).toBe(true);

    const imp = await runCli(['workflow', 'import', outFile, '--json'], { userDataDir: dstDir });
    expect(imp.exitCode).toBe(0);
    expect(loadWorkflows(dstDir)[0].id).toBe('wf-cli-io');
  });

  test('MCP 扩展至 20 个原子工具且 apply_preflight_safe_fixes 受白名单保护', async () => {
    expect(MCP_TOOLS.length).toBeGreaterThanOrEqual(20);
    expect(MCP_TOOLS.some(t => t.name === 'apply_preflight_safe_fixes')).toBe(true);

    const outside = path.join(tmpDir, 'outside.csv');
    fs.writeFileSync(outside, 'a\n=1+1\n', 'utf-8');
    const denied = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'apply_preflight_safe_fixes', arguments: { inputPaths: [outside], outputDir: allowDir } }
      },
      { userDataDir: tmpDir, isEnabled: () => true, getAllowedDirs: () => [allowDir] }
    );
    expect(denied?.result && (denied.result as { isError?: boolean }).isError).toBe(true);
  });
});
