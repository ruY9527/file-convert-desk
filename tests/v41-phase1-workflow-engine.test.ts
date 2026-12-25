import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { executeWorkflow, upsertWorkflow } from '../src/main/workflow-store';

describe('v4.1 Phase 1: Workflow Studio v2 Execution Engine', () => {
  let tmpDir: string;
  let outDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v41-p1-'));
    outDir = path.join(tmpDir, 'out');
    fs.mkdirSync(outDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('preflight 节点在 block-on-high 策略下阻断后续 sha256 节点', async () => {
    const input = path.join(tmpDir, 'secret.txt');
    fs.writeFileSync(input, '联系电话：13800138000\n', 'utf-8');

    upsertWorkflow(tmpDir, {
      id: 'wf-block',
      name: '合规阻断管道',
      presetId: 'academic-pdf',
      steps: [
        { id: 's-preflight', kind: 'preflight', enabled: true, preflightPolicy: 'block-on-high' },
        { id: 's-sha', kind: 'sha256', enabled: true }
      ]
    });

    const res = await executeWorkflow({
      userDataDir: tmpDir,
      workflowIdOrName: 'wf-block',
      inputPaths: [input],
      outputDir: outDir
    });

    expect(res.blocked).toBe(true);
    expect(res.preflightReport?.highCount).toBeGreaterThan(0);
    expect(res.checksumFiles).toHaveLength(0);
    expect(res.stepResults).toHaveLength(1);
    expect(res.stepResults[0].status).toBe('blocked');
  });

  test('preflight 节点在 warn-only 策略下继续执行后续 sha256 节点，禁用节点被跳过', async () => {
    const input = path.join(tmpDir, 'warn.txt');
    fs.writeFileSync(input, '邮箱：test@example.com\n', 'utf-8');

    upsertWorkflow(tmpDir, {
      id: 'wf-warn',
      name: '警告继续管道',
      presetId: 'academic-pdf',
      steps: [
        { id: 's-disabled', kind: 'convert', enabled: false, refId: 'academic-pdf' },
        { id: 's-preflight', kind: 'preflight', enabled: true, preflightPolicy: 'warn-only' },
        { id: 's-sha', kind: 'sha256', enabled: true }
      ]
    });

    const res = await executeWorkflow({
      userDataDir: tmpDir,
      workflowIdOrName: 'wf-warn',
      inputPaths: [input],
      outputDir: outDir
    });

    expect(res.blocked).toBe(false);
    expect(res.stepResults[0].status).toBe('skipped');
    expect(res.stepResults[1].status).toBe('completed');
    expect(res.stepResults[2].status).toBe('completed');
    expect(res.checksumFiles).toHaveLength(1);
    expect(fs.existsSync(res.checksumFiles[0])).toBe(true);
  });
});
