import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  exportSingleWorkflow,
  importSingleWorkflow,
  loadWorkflows,
  upsertWorkflow
} from '../src/main/workflow-store';

describe('v4.5 Phase 2: Single Workflow Export/Import (.fcd-workflow.json)', () => {
  let tmpDir: string;
  let targetDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v45-wf-src-'));
    targetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v45-wf-dst-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(targetDir, { recursive: true, force: true });
  });

  test('导出单条工作流并导入到另一配置目录，保留 steps[] 与 preflightPolicy', () => {
    upsertWorkflow(tmpDir, {
      id: 'wf-export-1',
      name: '合同合规发布',
      presetId: 'academic-pdf',
      steps: [
        { id: 's1', kind: 'convert', enabled: true, refId: 'academic-pdf' },
        { id: 's2', kind: 'preflight', enabled: true, preflightPolicy: 'block-on-high' },
        { id: 's3', kind: 'sha256', enabled: true }
      ]
    });

    const outPath = path.join(tmpDir, 'contract.fcd-workflow.json');
    exportSingleWorkflow(tmpDir, 'wf-export-1', outPath);
    expect(fs.existsSync(outPath)).toBe(true);

    const imported = importSingleWorkflow(targetDir, outPath);
    expect(imported.id).toBe('wf-export-1');
    expect(imported.steps?.[1].preflightPolicy).toBe('block-on-high');
    expect(loadWorkflows(targetDir)).toHaveLength(1);
  });
});
