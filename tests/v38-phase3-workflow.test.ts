import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { savePreset } from '../src/main/preset-store';
import { deleteWorkflow, executeWorkflow, loadWorkflows, upsertWorkflow } from '../src/main/workflow-store';

describe('v3.8 Phase 3: Cross-Stage Workflow Chain', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v38-p3-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('工作流 CRUD 持久化并支持串联转换 + SHA-256 存证校验文件', async () => {
    savePreset(tmpDir, { id: 'wf-txt', name: '转 TXT', targetFormat: 'txt', options: {} });
    upsertWorkflow(tmpDir, {
      id: 'wf1',
      name: '归档工作流',
      presetId: 'wf-txt',
      generateSha256: true
    });
    expect(loadWorkflows(tmpDir).length).toBe(1);

    const src = path.join(tmpDir, 'note.md');
    fs.writeFileSync(src, '# 标题\n正文内容', 'utf-8');
    const outDir = path.join(tmpDir, 'out');

    const res = await executeWorkflow({
      userDataDir: tmpDir,
      workflowIdOrName: 'wf1',
      inputPaths: [src],
      outputDir: outDir
    });
    expect(res.errors).toEqual([]);
    expect(res.converted.length).toBe(1);
    expect(res.checksumFiles.length).toBe(1);
    expect(fs.existsSync(res.checksumFiles[0])).toBe(true);
    expect(fs.readFileSync(res.checksumFiles[0], 'utf-8')).toMatch(/^[0-9a-f]{64}  /);

    deleteWorkflow(tmpDir, 'wf1');
    expect(loadWorkflows(tmpDir).length).toBe(0);
  });
});
