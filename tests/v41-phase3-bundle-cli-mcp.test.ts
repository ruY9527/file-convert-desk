import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { exportWorkspaceBundle, importWorkspaceBundle, previewWorkspaceBundle } from '../src/main/bundle-service';
import { upsertWorkflow } from '../src/main/workflow-store';
import { runCli } from '../src/cli/index';
import { MCP_TOOLS } from '../src/main/mcp-tools-schema';
import { handleMcpRequest } from '../src/main/mcp-server';

describe('v4.1 Phase 3: Bundle v2, CLI preflight/bundle & MCP 19 tools', () => {
  let tmpDir: string;
  let allowDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v41-p3-'));
    allowDir = path.join(tmpDir, 'allowed');
    fs.mkdirSync(allowDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('bundle Dry-Run 预览与 skip/rename 冲突策略', () => {
    upsertWorkflow(tmpDir, { id: 'wf-1', name: '法务管道', presetId: 'academic-pdf' });
    const bundlePath = path.join(tmpDir, 'team.fcd-bundle.json');
    exportWorkspaceBundle(tmpDir, bundlePath);

    const preview = previewWorkspaceBundle(tmpDir, bundlePath);
    expect(preview.conflictWorkflows).toContain('法务管道');

    const skipRes = importWorkspaceBundle(tmpDir, bundlePath, { conflictPolicy: 'skip' });
    expect(skipRes.importedWorkflows).toBe(0);
    expect(skipRes.skippedConflicts).toBeGreaterThan(0);

    const renameRes = importWorkspaceBundle(tmpDir, bundlePath, { conflictPolicy: 'rename' });
    expect(renameRes.importedWorkflows).toBe(1);
  });

  test('CLI preflight 支持 --fail-on high 返回退出码 2 与 --json 输出', async () => {
    const file = path.join(allowDir, 'leak.txt');
    fs.writeFileSync(file, '手机：13800138000\n', 'utf-8');

    const res = await runCli(['preflight', file, '--fail-on', 'high', '--json'], { userDataDir: tmpDir });
    expect(res.exitCode).toBe(2);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.highCount).toBeGreaterThan(0);
  });

  test('MCP 工具列表扩展至 19+ 个且 audit_preflight / run_workflow 受白名单保护', async () => {
    expect(MCP_TOOLS.length).toBeGreaterThanOrEqual(19);
    expect(MCP_TOOLS.some(t => t.name === 'audit_preflight')).toBe(true);
    expect(MCP_TOOLS.some(t => t.name === 'run_workflow')).toBe(true);

    const outside = path.join(tmpDir, 'outside.txt');
    fs.writeFileSync(outside, 'hi', 'utf-8');
    const denied = await handleMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'audit_preflight', arguments: { inputPaths: [outside] } } },
      { userDataDir: tmpDir, isEnabled: () => true, getAllowedDirs: () => [allowDir] }
    );
    expect(denied?.result && (denied.result as { isError?: boolean }).isError).toBe(true);
  });
});
