import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadSettings, normalizeSettings, saveSettings } from '../src/main/settings-store';
import { exportWorkspaceBundle, importWorkspaceBundle } from '../src/main/bundle-service';
import { searchDocuments, dryRunDocReplace, replaceDocumentsInCopy } from '../src/converter/doc-search';
import { escapeHtmlReplacementText, escapeXmlReplacementText } from '../src/converter/doc-replace';
import { runCli } from '../src/cli/index';

describe('v5.3 架构瘦身、自动化工作流贯通与规范包 3.1', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v53-'));
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  test('normalizeSettings 完整保留热文件夹/定时任务的 workflow 绑定与 pinnedTools', () => {
    const normalized = normalizeSettings({
      watchFolders: [
        {
          id: 'w1',
          enabled: true,
          inputDir: '/in',
          outputDir: '/out',
          presetId: 'academic-pdf',
          actionType: 'workflow',
          workflowId: 'wf-legal-01'
        }
      ],
      scheduledTasks: [
        {
          id: 's1',
          name: '每日合规归档',
          enabled: true,
          inputDir: '/in',
          outputDir: '/out',
          presetId: 'academic-pdf',
          actionType: 'workflow',
          workflowId: 'wf-legal-01',
          schedule: { kind: 'daily', hour: 18, minute: 30 }
        }
      ],
      pinnedTools: {
        pdf: ['merge', 'seam-stamp', 'merge'],
        docs: ['preflight', 'slides']
      }
    });

    expect(normalized.watchFolders[0].actionType).toBe('workflow');
    expect(normalized.watchFolders[0].workflowId).toBe('wf-legal-01');
    expect(normalized.scheduledTasks?.[0].actionType).toBe('workflow');
    expect(normalized.scheduledTasks?.[0].workflowId).toBe('wf-legal-01');
    expect(normalized.pinnedTools).toEqual({
      pdf: ['merge', 'seam-stamp'],
      docs: ['preflight', 'slides']
    });
  });

  test('团队规范包 3.1 支持可选导出并去重合并恢复 pinnedTools', () => {
    const srcDir = path.join(tmp, 'src-userData');
    const dstDir = path.join(tmp, 'dst-userData');
    const bundlePath = path.join(tmp, 'team-v53.fcd-bundle.json');

    saveSettings(srcDir, {
      pinnedTools: { pdf: ['merge', 'seam-stamp'], docs: ['preflight'] }
    });
    const exported = exportWorkspaceBundle(srcDir, bundlePath);
    expect(exported.pinnedTools).toEqual({ pdf: ['merge', 'seam-stamp'], docs: ['preflight'] });

    saveSettings(dstDir, {
      pinnedTools: { pdf: ['compress', 'merge'], docs: ['slides'] }
    });
    importWorkspaceBundle(dstDir, bundlePath);
    const merged = loadSettings(dstDir).pinnedTools;
    expect(merged?.pdf).toEqual(['compress', 'merge', 'seam-stamp']);
    expect(merged?.docs).toEqual(['slides', 'preflight']);
  });

  test('doc-search / doc-replace 拆分后全文检索与副本替换行为 100% 兼容', async () => {
    const srcFile = path.join(tmp, 'sample.txt');
    const copyDir = path.join(tmp, 'copy-out');
    fs.writeFileSync(srcFile, 'Hello OldBrand\nSecond line OldBrand', 'utf-8');

    const searchRes = await searchDocuments({ inputPaths: [srcFile], query: 'OldBrand' });
    expect(searchRes.totalHits).toBe(2);

    const dry = await dryRunDocReplace({ inputPaths: [srcFile], query: 'OldBrand', replacement: 'NewBrand' });
    expect(dry.length).toBe(1);
    expect(dry[0].matchCount).toBe(2);

    const replaced = await replaceDocumentsInCopy({
      inputPaths: [srcFile],
      query: 'OldBrand',
      replacement: 'NewBrand',
      outputDir: copyDir
    });
    expect(replaced.totalReplacements).toBe(2);
    expect(fs.readFileSync(srcFile, 'utf-8')).toContain('OldBrand');
    expect(fs.readFileSync(replaced.replacedFiles[0].outputPath, 'utf-8')).toContain('NewBrand');
    expect(escapeHtmlReplacementText('<b>a</b>')).toBe('&lt;b&gt;a&lt;/b&gt;');
    expect(escapeXmlReplacementText('a&b')).toBe('a&amp;b');
  });

  test('src/cli/ 模块化拆分后 formats / presets / filename-lint 命令正常执行', async () => {
    const res = await runCli(['formats', '--json'], { userDataDir: tmp });
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(Array.isArray(parsed.outputFormats)).toBe(true);
    expect(parsed.outputFormats.length).toBeGreaterThan(10);

    const cleanDir = path.join(tmp, 'clean-names');
    fs.mkdirSync(cleanDir, { recursive: true });
    fs.writeFileSync(path.join(cleanDir, 'report-2026.txt'), 'ok', 'utf-8');
    const lintRes = await runCli(['filename-lint', cleanDir, '--json'], { userDataDir: tmp });
    expect(lintRes.exitCode).toBe(0);
  });
});
