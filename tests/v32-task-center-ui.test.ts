import * as fs from 'fs';
import * as path from 'path';
import { getMissingKeys } from '../src/i18n';
import { DEFAULT_SETTINGS } from '../src/types';
import { normalizeSettings } from '../src/main/settings-store';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

describe('v3.2 阶段 2~4：IPC / Preload / UI / i18n 契约', () => {
  const channels = [
    'jobs-list', 'jobs-check-duplicates', 'jobs-cancel', 'jobs-move-front',
    'jobs-retry', 'jobs-pause', 'jobs-resume', 'jobs-cancel-pending', 'jobs-clear-finished'
  ];

  test('全部 jobs-* IPC channel 已在 convert-ipc.ts 注册', () => {
    const convertIpc = read('src/main/ipc/convert-ipc.ts');
    for (const channel of channels) {
      expect(convertIpc).toContain(`ipcMain.handle('${channel}'`);
    }
    expect(read('src/main/index.ts')).toContain("'jobs-snapshot'");
  });

  test('preload.ts 与 electron.d.ts 同步暴露全部 jobs API 与快照事件', () => {
    const preload = read('src/main/preload.ts');
    const dts = read('src/renderer/electron.d.ts');
    const methods = [
      'jobsList', 'jobsCheckDuplicates', 'jobsCancel', 'jobsMoveFront', 'jobsRetry',
      'jobsPause', 'jobsResume', 'jobsCancelPending', 'jobsClearFinished',
      'onJobsSnapshot', 'removeJobsSnapshotListener'
    ];
    for (const method of methods) {
      expect(preload).toContain(method);
      expect(dts).toContain(method);
    }
  });

  test('四套 i18n 语言包包含全部新增键且无缺失', () => {
    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const) {
      expect(getMissingKeys(locale)).toEqual([]);
      const pack = read(`src/i18n/${locale}.ts`);
      expect(pack).toContain('taskCenterTitle:');
      expect(pack).toContain('dupModalSkip:');
      expect(pack).toContain('warnDuplicateCompletedTitle:');
      expect(pack).toContain('dupAllSkipped:');
    }
  });

  test('warnDuplicateCompleted 默认开启且 settings-store 容错归一化', () => {
    expect(DEFAULT_SETTINGS.warnDuplicateCompleted).toBe(true);
    expect(normalizeSettings({}).warnDuplicateCompleted).toBe(true);
    expect(normalizeSettings({ warnDuplicateCompleted: false }).warnDuplicateCompleted).toBe(false);
  });

  test('TaskCenterDrawer 含统计/控制/筛选/来源徽章/进度/耗时/单任务操作', () => {
    const src = read('src/renderer/components/TaskCenterDrawer.tsx');
    expect(src).toContain('useModalA11y');
    expect(src).toContain('task-drawer-stats');
    expect(src).toContain('taskCenterPause');
    expect(src).toContain('taskCenterResume');
    expect(src).toContain('taskCenterCancelPending');
    expect(src).toContain('taskCenterClearFinished');
    expect(src).toContain('task-source-badge');
    expect(src).toContain('task-progress-fill');
    expect(src).toContain('formatElapsed');
    expect(src).toContain('actions.moveFront');
    expect(src).toContain('actions.retry');
    expect(src).toContain('openFile');
    expect(src).toContain('showItemInFolder');
  });

  test('Sidebar 迷你胶囊兼容折叠与展开态，固定高度防抖动', () => {
    const src = read('src/renderer/components/Sidebar.tsx');
    expect(src).toContain('sidebar-task-pill');
    expect(src).toContain('onOpenTaskCenter');
    expect(src).toContain("collapsed ? 'centered' : ''");
    expect(src).toContain('sidebar-task-pill-bar');
    const css = ['base.css', 'layout.css', 'components.css', 'tools.css', 'modals.css']
      .map(f => read(`src/renderer/styles/${f}`)).join('\n');
    expect(css).toMatch(/\.sidebar-task-pill\s*\{[^}]*height:\s*36px/);
    expect(css).toMatch(/\.task-drawer\s*\{[^}]*width:\s*440px/);
    expect(css).toContain('scrollbar-gutter: stable');
  });

  test('DuplicateConfirmModal 汇总两组、三按钮与不再提示复选框', () => {
    const src = read('src/renderer/components/DuplicateConfirmModal.tsx');
    expect(src).toContain('useModalA11y');
    expect(src).toContain("status === 'active'");
    expect(src).toContain("status === 'recent-completed'");
    expect(src).toContain('dupModalViewCenter');
    expect(src).toContain('dupModalSkip');
    expect(src).toContain('dupModalForce');
    expect(src).toContain('dupModalSuppressWarn');
    expect(src).toContain('openFile');
  });

  test('useConversion 提交前调用 jobsCheckDuplicates 并接入弹窗决策', () => {
    const src = read('src/renderer/hooks/useConversion.ts');
    expect(src).toContain('jobsCheckDuplicates');
    expect(src).toContain('setDuplicatePending');
    expect(src).toContain('const resolveDuplicate');
    expect(src).toContain("action === 'force'");
    expect(src).toContain('warnDuplicateCompleted');
    expect(src).toContain('sourceMtimeMs: context.file.mtimeMs');
  });

  test('FileList 行尾徽章与设置页开关就位，全站无原生阻塞弹窗', () => {
    expect(read('src/renderer/components/FileList.tsx')).toContain('file-dup-badge');
    expect(read('src/renderer/components/ConversionSettings.tsx')).toContain('warnDuplicateCompletedTitle');
    expect(read('src/renderer/components/AppModals.tsx')).toContain('TaskCenterDrawer');
    expect(read('src/renderer/components/AppModals.tsx')).toContain('DuplicateConfirmModal');
    for (const file of ['src/renderer/components/TaskCenterDrawer.tsx', 'src/renderer/components/DuplicateConfirmModal.tsx']) {
      const src = read(file);
      expect(src).not.toMatch(/window\.(alert|confirm|prompt)\s*\(/);
    }
  });
});
