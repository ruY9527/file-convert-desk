import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadWorkflows, normalizeWorkflow, upsertWorkflow } from '../src/main/workflow-store';

describe('v4.0 Phase 2: Workflow Studio v2 Multi-Node Pipeline', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v40-p2-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('v1 工作流自动升格为 v2 多节点 steps[] 保持 100% 向下兼容', () => {
    const v1 = normalizeWorkflow({
      id: 'legacy',
      name: '旧工作流',
      presetId: 'academic-pdf',
      pdfRecipeId: 'r1',
      generateSha256: true
    });
    expect(v1?.schemaVersion).toBe(2);
    expect(v1?.steps?.map(s => s.kind)).toEqual(['convert', 'pdf-recipe', 'sha256']);
  });

  test('自定义多节点 steps[] 持久化与启停状态保持不变', () => {
    upsertWorkflow(tmpDir, {
      id: 'studio-v2',
      name: '合规发布管道',
      presetId: 'academic-pdf',
      steps: [
        { id: 's1', kind: 'convert', enabled: true, refId: 'academic-pdf' },
        { id: 's2', kind: 'preflight', enabled: true },
        { id: 's3', kind: 'sha256', enabled: false }
      ]
    });
    const saved = loadWorkflows(tmpDir).find(w => w.id === 'studio-v2');
    expect(saved?.steps?.length).toBe(3);
    expect(saved?.steps?.[1].kind).toBe('preflight');
    expect(saved?.steps?.[2].enabled).toBe(false);
  });
});
