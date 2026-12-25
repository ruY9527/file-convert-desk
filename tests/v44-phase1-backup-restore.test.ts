import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { exportBackup, importBackup } from '../src/main/backup-service';
import { getWorkflowsPath, loadWorkflows, upsertWorkflow } from '../src/main/workflow-store';

describe('v4.4 Phase 1: Backup Restore workflows.json fix', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v44-p1-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('导出备份 → 删除 workflows.json → 恢复备份后完整还原工作流', async () => {
    upsertWorkflow(tmpDir, {
      id: 'wf-backup-test',
      name: '法务外发管道',
      presetId: 'academic-pdf',
      steps: [
        { id: 's1', kind: 'preflight', enabled: true, preflightPolicy: 'block-on-high' },
        { id: 's2', kind: 'sha256', enabled: true }
      ]
    });

    const zipPath = path.join(tmpDir, 'backup.zip');
    await exportBackup(tmpDir, zipPath);
    const zipBuf = fs.readFileSync(zipPath);
    const wfFile = getWorkflowsPath(tmpDir);
    fs.unlinkSync(wfFile);
    expect(loadWorkflows(tmpDir)).toHaveLength(0);

    const restored = await importBackup(tmpDir, zipBuf);
    expect(restored.ok).toBe(true);
    const list = loadWorkflows(tmpDir);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('wf-backup-test');
    expect(list[0].steps?.[0].kind).toBe('preflight');
  });
});
