import * as fs from 'fs';
import * as path from 'path';
import { getMissingKeys, translate } from '../src/i18n';
import { DEFAULT_SETTINGS } from '../src/types';
import { normalizeSettings } from '../src/main/settings-store';
import { formatExactTime, formatRelativeTime } from '../src/renderer/utils/time';
import { hasDraggedFiles } from '../src/renderer/utils/drop';

const root = path.join(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf-8');

describe('v2.6 阶段 1：减法清理与真实 Bug 修复', () => {
  test('四套 i18n 语言包均新增 clearQueue 且无缺失 key', () => {
    expect(translate('zh-CN', 'clearQueue')).toBe('清空列表');
    expect(translate('zh-TW', 'clearQueue')).toBe('清空清單');
    expect(translate('en-US', 'clearQueue')).toBe('Clear list');
    expect(translate('ja-JP', 'clearQueue')).toBe('リストをクリア');
    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const) {
      expect(getMissingKeys(locale)).toEqual([]);
    }
  });

  test('App.tsx 清空队列按钮使用 clearQueue，顶栏移除重复主题/脱敏/语言下拉', () => {
    const app = read('src/renderer/App.tsx')
      + read('src/renderer/components/MainContent.tsx')
      + read('src/renderer/components/AppModals.tsx');
    expect(app).toContain("t('clearQueue')");
    expect(app).not.toContain('LOCALES');
    expect((app.match(/onToggleTheme=\{toggleTheme\}/g) || []).length).toBe(1);
    expect(app).toContain('renderTopbarActions');
    expect(app).toContain('HelpModal');
  });

  test('版本号来自 package.json（主进程 IPC + Vite 构建常量），无硬编码 v2.4.0', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Number(pkg.version.split('.')[0]) * 100 + Number(pkg.version.split('.')[1])).toBeGreaterThanOrEqual(206);
    expect(read('vite.config.ts')).toContain('__APP_VERSION__');
    expect(read('src/main/ipc/system-ipc.ts')).toContain("ipcMain.handle('get-app-version'");
    expect(read('src/main/preload.ts')).toContain('getAppVersion');
    expect(read('src/renderer/electron.d.ts')).toContain('getAppVersion()');
    expect(read('src/renderer/components/Sidebar.tsx')).not.toContain('v2.4.0');
    expect(read('src/renderer/components/Sidebar.tsx')).toContain('appVersion');
  });

  test('帮助弹窗接入 useModalA11y 与双列快捷键表格', () => {
    const help = read('src/renderer/components/HelpModal.tsx');
    expect(help).toContain('useModalA11y');
    expect(help).toContain('shortcut-table');
    expect(help).toContain("t('shortcutSwitchNav')");
    expect(help).toContain("t('shortcutSettings')");
    expect(help).toContain("t('shortcutToggleSidebar')");
  });
});

describe('v2.6 阶段 2：统一矢量图标 + 控件高度阶梯 + 去框套框', () => {
  test('Icons.tsx 零依赖且统一 16px / 1.75 / currentColor', () => {
    const icons = read('src/renderer/components/Icons.tsx');
    expect(icons).not.toContain("from './");
    expect(icons).toContain('size = 16');
    expect(icons).toContain('strokeWidth={1.75}');
    expect(icons).toContain('stroke="currentColor"');
    for (const name of ['Convert', 'Toolbox', 'History', 'Zap', 'Settings', 'Sun', 'Moon',
      'Help', 'Shield', 'Trash', 'Plus', 'Folder', 'File', 'Search', 'PanelLeft', 'Check', 'X', 'ChevronRight']) {
      expect(icons).toContain(`export const ${name}:`);
    }
  });

  test('渲染层组件无 Emoji UI 图标', () => {
    const dir = path.join(root, 'src/renderer/components');
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.tsx'))) {
      expect(emoji.test(fs.readFileSync(path.join(dir, file), 'utf-8'))).toBe(false);
    }
  });

  test('global.css 落地 52px 顶栏与 30/36/40 控件阶梯', () => {
    const css = ['base.css', 'layout.css', 'components.css', 'tools.css', 'modals.css']
      .map(f => read(`src/renderer/styles/${f}`)).join('\n');
    expect(css).toContain('flex: 0 0 52px');
    expect(css).toMatch(/\.btn-sm\s*\{[^}]*height: 30px/);
    expect(css).toMatch(/\.input-sm,\s*\.select-sm,\s*\.format-select\s*\{[^}]*height: 30px/);
    expect(css).toMatch(/\.btn\s*\{[^}]*height: 36px/);
    expect(css).toMatch(/\.input,\s*\n\.select,\s*\n\.textarea,\s*\n\.format-select\s*\{[^}]*height: 36px/);
    expect(css).toMatch(/\.btn-lg\s*\{[^}]*height: 40px/);
  });

  test('FileList 去框套框且自定义路径默认折叠', () => {
    const app = read('src/renderer/App.tsx') + read('src/renderer/components/MainContent.tsx');
    expect(app).not.toContain('className="card workspace-files"');
    const fileList = read('src/renderer/components/FileList.tsx');
    expect(fileList).toContain('file-list-panel');
    expect(fileList).toContain('expandedPaths');
    expect(fileList).toContain('aria-expanded={expanded}');
  });
});

describe('v2.6 阶段 3：全局拖拽 + 侧边栏折叠 + 队列角标 + 快捷键', () => {
  test('GlobalDropOverlay 使用 dragCounterRef 并在窗口级监听', () => {
    const overlay = read('src/renderer/components/GlobalDropOverlay.tsx');
    expect(overlay).toContain('dragCounterRef');
    expect(overlay).toContain("window.addEventListener('dragenter'");
    expect(overlay).toContain("window.addEventListener('drop'");
    expect(overlay).toContain('global-drop-overlay');
  });

  test('hasDraggedFiles 仅识别文件拖拽', () => {
    expect(hasDraggedFiles(null)).toBe(false);
    expect(hasDraggedFiles({ types: ['text/plain'] } as unknown as DataTransfer)).toBe(false);
    expect(hasDraggedFiles({ types: ['Files'] } as unknown as DataTransfer)).toBe(true);
  });

  test('sidebarCollapsed 设置项归一化与默认值', () => {
    expect(DEFAULT_SETTINGS.sidebarCollapsed).toBe(false);
    expect(normalizeSettings({}).sidebarCollapsed).toBe(false);
    expect(normalizeSettings({ sidebarCollapsed: true }).sidebarCollapsed).toBe(true);
  });

  test('App.tsx 注册 1~5 / 逗号 / B 快捷键并传递队列角标', () => {
    const app = read('src/renderer/App.tsx');
    expect(app).toContain("NAV_ORDER[Number(key) - 1]");
    expect(app).toContain("key === ','");
    expect(app).toContain("key === 'b'");
    expect(app).toContain('pendingCount={pendingCount}');
    expect(app).toContain('collapsed={sidebarCollapsed}');
  });
});

describe('v2.6 阶段 4：历史记录搜索筛选 + 设置页左右对齐行', () => {
  test('HistoryView 关键词/状态筛选与相对时间', () => {
    const view = read('src/renderer/components/HistoryView.tsx');
    expect(view).toContain("t('historySearch')");
    expect(view).toContain('statusFilter');
    expect(view).toContain('formatRelativeTime');
    expect(view).toContain('formatExactTime');
    expect(view).toContain('title={formatExactTime(entry.createdAt, locale)}');
  });

  test('formatRelativeTime 与精确时间格式化', () => {
    const now = new Date('2026-12-23T12:00:00.000Z').getTime();
    const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
    const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
      translate('zh-CN', key, params);
    expect(formatRelativeTime(at(0), 'zh-CN', t, now)).toBe('刚刚');
    expect(formatRelativeTime(at(5), 'zh-CN', t, now)).toBe('5 分钟前');
    expect(formatRelativeTime(at(180), 'zh-CN', t, now)).toBe('3 小时前');
    expect(formatRelativeTime(at(60 * 48), 'zh-CN', t, now)).toBe('2 天前');
    expect(formatRelativeTime(at(60 * 24 * 40), 'zh-CN', t, now)).toMatch(/\d{4}\//);
    expect(formatExactTime('invalid', 'zh-CN')).toBe('invalid');
  });

  test('ConversionSettings 使用左右对齐行与静默保存提示', () => {
    const settings = read('src/renderer/components/ConversionSettings.tsx');
    expect(settings).toContain('className="settings-row"');
    expect(settings).toContain('settings-row-label');
    expect(settings).toContain('settings-row-control');
    expect(settings).toContain("t('settingsSaved')");
    const allCss = ['base.css', 'layout.css', 'components.css', 'tools.css', 'modals.css']
      .map(f => read(`src/renderer/styles/${f}`)).join('\n');
    expect(allCss).toContain('.settings-row');
  });
});
