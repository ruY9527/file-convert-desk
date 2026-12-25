import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { findShortcutConflicts, normalizeShortcut } from '../src/renderer/utils/shortcuts';
import { exportWorkspaceBundle, importWorkspaceBundle } from '../src/main/bundle-service';
import { savePreset } from '../src/main/preset-store';
import { upsertWorkflow } from '../src/main/workflow-store';

describe('v4.0 Phase 3: Custom Shortcuts & Team Workspace Bundle', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v40-p3-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('normalizeShortcut 与 findShortcutConflicts 准确检测快捷键冲突', () => {
    expect(normalizeShortcut('ctrl+shift+k')).toBe('Mod+Shift+K');
    expect(normalizeShortcut('cmd+o')).toBe('Mod+O');

    expect(findShortcutConflicts({})).toEqual([]);
    const conflicts = findShortcutConflicts({ addFiles: 'ctrl+k' });
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].combo).toBe('Mod+K');
    expect(conflicts[0].actions).toEqual(expect.arrayContaining(['commandPalette', 'addFiles']));
  });

  test('exportWorkspaceBundle / importWorkspaceBundle 完整导出导入并剔除敏感密钥', () => {
    const srcDir = path.join(tmpDir, 'src');
    const dstDir = path.join(tmpDir, 'dst');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.mkdirSync(dstDir, { recursive: true });

    savePreset(srcDir, { id: 'team-pdf', name: '团队标准 PDF', targetFormat: 'pdf', options: { apiKey: 'LEAK' } as never });
    upsertWorkflow(srcDir, { id: 'team-wf', name: '团队工作流', presetId: 'team-pdf', generateSha256: true });

    const bundleFile = path.join(tmpDir, 'team.fcd-bundle.json');
    exportWorkspaceBundle(srcDir, bundleFile);
    const rawText = fs.readFileSync(bundleFile, 'utf-8');
    expect(rawText).not.toContain('LEAK');

    const res = importWorkspaceBundle(dstDir, bundleFile);
    expect(res.importedPresets).toBeGreaterThanOrEqual(1);
    expect(res.importedWorkflows).toBe(1);
  });
});
