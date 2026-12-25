import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { executeWorkflow, upsertWorkflow } from '../src/main/workflow-store';
import { runCli } from '../src/cli/index';

describe('v4.7: Workflow preflightProfile & CLI directory scan', () => {
  let tmpDir: string;
  let scanDir: string;
  let outDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v47-'));
    scanDir = path.join(tmpDir, 'docs');
    outDir = path.join(tmpDir, 'out');
    fs.mkdirSync(scanDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('Workflow preflight 节点透传 dev-secrets 模板并阻断模拟 API Key', async () => {
    const sample = path.join(scanDir, 'env.txt');
    const fakeKey = ['sk', 'abcdefghijklmnopqrstuvwxyz1234'].join('-');
    fs.writeFileSync(sample, `KEY=${fakeKey}\n`, 'utf-8');

    upsertWorkflow(tmpDir, {
      id: 'wf-dev-gate',
      name: '研发密钥门禁',
      presetId: 'academic-pdf',
      steps: [
        { id: 's1', kind: 'preflight', enabled: true, preflightPolicy: 'block-on-high', preflightProfile: 'dev-secrets' },
        { id: 's2', kind: 'sha256', enabled: true }
      ]
    });

    const res = await executeWorkflow({
      userDataDir: tmpDir,
      workflowIdOrName: 'wf-dev-gate',
      inputPaths: [sample],
      outputDir: outDir
    });
    expect(res.blocked).toBe(true);
    expect(res.preflightReport?.profile).toBe('dev-secrets');
    expect(res.checksumFiles).toHaveLength(0);
  });

  test('fcd preflight <dir> 支持递归目录扫描并输出汇总报告', async () => {
    const sub = path.join(scanDir, 'nested');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(scanDir, 'ok.txt'), 'hello world\n', 'utf-8');
    fs.writeFileSync(path.join(sub, 'contract.md'), 'CONFIDENTIAL\n', 'utf-8');

    const res = await runCli(['preflight', scanDir, '--profile', 'legal', '--json'], { userDataDir: tmpDir });
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.totalFiles).toBe(2);
    expect(parsed.mediumCount).toBeGreaterThan(0);
  });
});
