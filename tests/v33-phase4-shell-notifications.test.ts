import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getMissingKeys } from '../src/i18n';
import { DEFAULT_SETTINGS } from '../src/types';
import { DEFAULT_AGGREGATION_WINDOW_MS, NotificationAggregator } from '../src/main/notification-aggregator';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

const setUserTasks = jest.fn();
const dockSetMenu = jest.fn();
const notificationOn = jest.fn();
const notificationShow = jest.fn();
const menuBuildFromTemplate = jest.fn((template: unknown) => template);
const nativeThemeOn = jest.fn();

jest.mock('electron', () => ({
  app: {
    setUserTasks: (...args: unknown[]) => setUserTasks(...args),
    dock: { setMenu: (...args: unknown[]) => dockSetMenu(...args) },
    quit: jest.fn(),
    getPath: jest.fn()
  },
  Menu: { buildFromTemplate: (template: unknown) => menuBuildFromTemplate(template) },
  Notification: jest.fn().mockImplementation(() => ({ on: notificationOn, show: notificationShow })),
  nativeTheme: { on: (...args: unknown[]) => nativeThemeOn(...args), themeSource: 'system', shouldUseDarkColors: false }
}));

import {
  createBatchNotifier, navKeyFromArgv, setupShellShortcuts, SHORTCUT_ITEMS
} from '../src/main/shell-integration';

describe('v3.3 阶段 4：批量完成聚合通知与 Jump List / Dock 快捷菜单', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v33-shell-'));
    setUserTasks.mockClear();
    dockSetMenu.mockClear();
    notificationOn.mockClear();
    notificationShow.mockClear();
    menuBuildFromTemplate.mockClear();
  });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  test('1500ms 窗口内 50 个终态事件合并为 1 条汇总通知', () => {
    expect(DEFAULT_AGGREGATION_WINDOW_MS).toBe(1500);
    const summaries: { success: number; failed: number; cancelled: number; total: number }[] = [];
    const timers: { callbacks: Map<unknown, () => void>; seq: number } = { callbacks: new Map(), seq: 0 };
    const aggregator = new NotificationAggregator({
      notify: s => summaries.push(s),
      timers: {
        set: (fn, ms) => {
          expect(ms).toBe(1500);
          const handle = ++timers.seq;
          timers.callbacks.set(handle, fn);
          return handle;
        },
        clear: handle => { timers.callbacks.delete(handle); }
      }
    });
    for (let i = 0; i < 48; i++) aggregator.record({ jobId: `j${i}`, status: 'completed', source: 'manual' });
    for (let i = 0; i < 1; i++) aggregator.record({ jobId: `f${i}`, status: 'failed', source: 'watch-folder' });
    for (let i = 0; i < 1; i++) aggregator.record({ jobId: `c${i}`, status: 'cancelled', source: 'scheduler' });
    expect(summaries).toHaveLength(0);
    expect(timers.callbacks.size).toBe(1);
    const only = Array.from(timers.callbacks.values())[0];
    only();
    expect(summaries).toEqual([{ success: 48, failed: 1, cancelled: 1, total: 50 }]);
    expect(timers.callbacks.size).toBe(0);

    // flush 立即汇总，dispose 丢弃未到期事件
    aggregator.record({ jobId: 'x', status: 'completed' });
    aggregator.flush();
    expect(summaries).toHaveLength(2);
    aggregator.record({ jobId: 'y', status: 'failed' });
    aggregator.dispose();
    expect(timers.callbacks.size).toBe(0);
    aggregator.flush();
    expect(summaries).toHaveLength(2);
  });

  test('createBatchNotifier 默认开启、可关闭，点击聚焦窗口并展开任务中心', () => {
    const t = (key: string, params?: Record<string, string | number>) => {
      const templates: Record<string, string> = {
        notifyBatchTitle: '批量转换完成',
        notifyBatchBody: '成功 {success} 个，失败 {failed} 个，已取消 {cancelled} 个'
      };
      return (templates[key] || key).replace(/\{(\w+)\}/g, (_, k) => String(params?.[k] ?? ''));
    };
    const send = jest.fn();
    const win = { show: jest.fn(), focus: jest.fn(), webContents: { send } };
    const notifier = createBatchNotifier({
      t: t as never,
      getUserData: () => tmp,
      getMainWindow: () => win as never,
      windowMs: 10
    });
    notifier.record({ jobId: '1', status: 'completed' });
    notifier.record({ jobId: '2', status: 'failed' });
    notifier.flush();
    expect(notificationShow).toHaveBeenCalledTimes(1);
    // 点击通知回调
    const clickHandler = notificationOn.mock.calls[0][1] as () => void;
    clickHandler();
    expect(win.show).toHaveBeenCalled();
    expect(win.focus).toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith('open-task-center');

    // 设置关闭后不弹通知
    fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
      ...DEFAULT_SETTINGS, notifyOnBatchComplete: false
    }));
    notificationShow.mockClear();
    notifier.record({ jobId: '3', status: 'completed' });
    notifier.flush();
    expect(notificationShow).not.toHaveBeenCalled();
    notifier.dispose();
  });

  test('Jump List / Dock 快捷项与 --nav 单实例跳转契约', () => {
    expect(SHORTCUT_ITEMS.map(i => i.key)).toEqual(['convert', 'pdf-toolbox', 'tasks', 'redact']);
    expect(navKeyFromArgv(['electron', 'app', '--nav', 'tasks'])).toBe('tasks');
    expect(navKeyFromArgv(['electron', 'app', '--nav', 'unknown'])).toBeNull();
    expect(navKeyFromArgv(['electron', 'app'])).toBeNull();

    const original = process.platform;
    const t = (key: string) => key;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    setupShellShortcuts({ t: t as never, onNav: jest.fn() });
    expect(setUserTasks).toHaveBeenCalledTimes(1);
    expect(setUserTasks.mock.calls[0][0]).toHaveLength(4);
    expect(setUserTasks.mock.calls[0][0][2].arguments).toBe('--nav tasks');

    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
    setupShellShortcuts({ t: t as never, onNav: jest.fn() });
    expect(dockSetMenu).toHaveBeenCalledTimes(1);
    expect(dockSetMenu.mock.calls[0][0]).toHaveLength(4);
    Object.defineProperty(process, 'platform', { value: original, configurable: true });
  });

  test('主进程/Preload/渲染层 IPC 与四语言 i18n 契约齐备', () => {
    expect(read('src/main/index.ts')).toContain('requestSingleInstanceLock');
    expect(read('src/main/index.ts')).toContain("'second-instance'");
    expect(read('src/main/index.ts')).toContain('batchNotifier?.record');
    expect(read('src/main/shell-integration.ts')).toContain('app.setUserTasks');
    expect(read('src/main/shell-integration.ts')).toContain('app.dock.setMenu');
    expect(read('src/main/preload.ts')).toContain("'open-task-center'");
    expect(read('src/main/preload.ts')).toContain("'shell-nav'");
    expect(read('src/renderer/App.tsx')).toContain('onShellNav');
    expect(read('src/renderer/App.tsx')).toContain('onOpenTaskCenter');
    expect(read('src/renderer/components/ConversionSettings.tsx')).toContain('notifyEnableTitle');
    expect(DEFAULT_SETTINGS.notifyOnBatchComplete).toBe(true);
    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const) {
      expect(getMissingKeys(locale)).toEqual([]);
    }
  });
});
