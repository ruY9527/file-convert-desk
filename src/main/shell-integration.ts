/**
 * v3.3 阶段 4：操作系统外壳集成。
 * - Windows app.setUserTasks Jump List / macOS app.dock.setMenu 四个快捷入口；
 * - 单实例锁 --nav <key> 快捷跳转与启动参数 --convert；
 * - 批量完成聚合系统通知（点击聚焦窗口并展开 TaskCenterDrawer）。
 */
import { app, BrowserWindow, Menu, nativeTheme, Notification, Tray } from 'electron';
import type { TranslationKey } from '../i18n';
import type { AppSettings, ConversionOptions, ThemeMode } from '../types';
import type { JobQueue } from './job-queue';
import type { MiniWindow } from './mini-window';
import { NotificationAggregator } from './notification-aggregator';
import { loadSettings } from './settings-store';

export type ShortcutNavKey = 'convert' | 'pdf-toolbox' | 'tasks' | 'redact';

export const SHORTCUT_ITEMS: { key: ShortcutNavKey; labelKey: TranslationKey }[] = [
  { key: 'convert', labelKey: 'jumpListConvert' },
  { key: 'pdf-toolbox', labelKey: 'jumpListPdf' },
  { key: 'tasks', labelKey: 'jumpListTasks' },
  { key: 'redact', labelKey: 'jumpListRedact' }
];

/** 从命令行参数解析 --nav <key>（Jump List / Dock / 单实例二次启动） */
export function navKeyFromArgv(argv: string[]): ShortcutNavKey | null {
  const index = argv.indexOf('--nav');
  if (index < 0) return null;
  const key = argv[index + 1];
  return SHORTCUT_ITEMS.some(item => item.key === key) ? key as ShortcutNavKey : null;
}

/** 注册 Windows Jump List 与 macOS Dock 快捷菜单（平台 API 不存在时静默跳过） */
export function setupShellShortcuts(options: {
  t: (key: TranslationKey) => string;
  onNav: (key: ShortcutNavKey) => void;
}): void {
  const { t, onNav } = options;
  if (process.platform === 'win32' && typeof app.setUserTasks === 'function') {
    try {
      app.setUserTasks(SHORTCUT_ITEMS.map(item => ({
        program: process.execPath,
        arguments: `--nav ${item.key}`,
        title: t(item.labelKey),
        description: t(item.labelKey),
        iconPath: process.execPath,
        iconIndex: 0
      })));
    } catch { /* 快捷菜单注册失败不影响主流程 */ }
  }
  if (process.platform === 'darwin' && app.dock) {
    try {
      app.dock.setMenu(Menu.buildFromTemplate(SHORTCUT_ITEMS.map(item => ({
        label: t(item.labelKey),
        click: () => onNav(item.key)
      }))));
    } catch { /* 快捷菜单注册失败不影响主流程 */ }
  }
}

/** 创建批量完成聚合通知器（设置页开关关闭时不弹通知） */
export function createBatchNotifier(options: {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  getUserData: () => string;
  getMainWindow: () => BrowserWindow | null;
  windowMs?: number;
}): NotificationAggregator {
  return new NotificationAggregator({
    windowMs: options.windowMs,
    notify: summary => {
      if (loadSettings(options.getUserData()).notifyOnBatchComplete === false) return;
      const notification = new Notification({
        title: options.t('notifyBatchTitle'),
        body: options.t('notifyBatchBody', {
          success: summary.success, failed: summary.failed, cancelled: summary.cancelled
        }),
        silent: true
      });
      notification.on('click', () => {
        const win = options.getMainWindow();
        win?.show();
        win?.focus();
        win?.webContents.send('open-task-center');
      });
      notification.show();
    }
  });
}

/** 启动参数恢复：--convert 右键菜单文件与迷你悬浮窗全局快捷键 */
export function applyStartupOptions(options: {
  argv: string[];
  settings: AppSettings;
  jobQueue: JobQueue;
  miniWindow: MiniWindow;
  getMainWindow: () => BrowserWindow | null;
}): void {
  const convertIndex = options.argv.indexOf('--convert');
  if (convertIndex >= 0 && options.argv[convertIndex + 1]) {
    const inputPath = options.argv[convertIndex + 1];
    const submitOptions: ConversionOptions = {
      targetFormat: options.settings.lastTargetFormat,
      conflictStrategy: options.settings.conflictStrategy
    };
    options.jobQueue.submit({ source: 'manual', inputPath, options: submitOptions });
  }
  if (options.settings.miniWindowShortcut) {
    const res = options.miniWindow.setShortcut(options.settings.miniWindowShortcut);
    if (!res.ok) options.getMainWindow()?.webContents.send('mini-shortcut-status', res);
  }
}

/** 托盘图标与右键菜单（随语言切换即时刷新） */
export function refreshTrayMenu(
  tray: Tray | null,
  t: (key: TranslationKey) => string,
  getMainWindow: () => BrowserWindow | null
): void {
  if (!tray || tray.isDestroyed()) return;
  tray.setToolTip(t('appTitle'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('trayShow'), click: () => { getMainWindow()?.show(); getMainWindow()?.focus(); } },
    { type: 'separator' },
    { label: t('trayQuit'), click: () => app.quit() }
  ]));
}

export function createAppTray(options: {
  t: (key: TranslationKey) => string;
  resolveIcon: () => Electron.NativeImage;
  getMainWindow: () => BrowserWindow | null;
}): Tray {
  const icon = options.resolveIcon().resize({ width: 16, height: 16 });
  const tray = new Tray(icon);
  tray.setToolTip(options.t('appTitle'));
  tray.on('double-click', () => { options.getMainWindow()?.show(); options.getMainWindow()?.focus(); });
  refreshTrayMenu(tray, options.t, options.getMainWindow);
  return tray;
}

/** 将 UI 主题模式同步到 Electron nativeTheme 并向渲染进程推送解析结果 */
export function applyThemeMode(mode: ThemeMode, getMainWindow: () => BrowserWindow | null): void {
  nativeTheme.themeSource = mode;
  getMainWindow()?.webContents.send('theme-changed', {
    mode,
    resolved: nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  });
}

/** 订阅系统主题变化，仅注册一次监听 */
export function setupThemeSync(options: {
  getThemeMode: () => ThemeMode;
  getMainWindow: () => BrowserWindow | null;
}): void {
  nativeTheme.on('updated', () => applyThemeMode(options.getThemeMode(), options.getMainWindow));
  applyThemeMode(options.getThemeMode(), options.getMainWindow);
}
