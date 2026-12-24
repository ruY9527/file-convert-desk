import { app, BrowserWindow, nativeTheme, Tray } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { FileConverter } from '../converter';
import { Locale } from '../types';
import { detectLocale, translate, TranslationKey } from '../i18n';
import { loadSettings, saveSettings, getSettingsPath } from './settings-store';
import { loadLocalApiState } from './local-api';
import { loadHistory } from './history-store';
import { setMermaidRenderer } from '../converter/markdown-rich';
import { renderMermaidSvg } from './mermaid-renderer';
import { logger } from './logger';
import { JobQueue } from './job-queue';
import { createWorkerFactory } from './worker-factory';
import { renderHtmlToPdf } from './pdf-renderer';
import { MiniWindow } from './mini-window';
import { dispatchPostProcess } from './post-process-router';
import { installWindowNavGuards } from './nav-guard';
import {
  registerAllIpc, cleanupAllZipTempDirs, watchManager, scheduler, startScheduler, syncWatchers
} from './ipc';
import { IpcContext } from './ipc/context';
import { getCurrentAppDatasInfo } from './ipc/system-ipc';
import { resolveAppIcon } from './app-icon';
import { cleanupClipboardTempDir } from './clipboard-service';
import type { BatchEvent, NotificationAggregator } from './notification-aggregator';
import {
  applyStartupOptions, applyThemeMode, createAppTray, createBatchNotifier, navKeyFromArgv,
  refreshTrayMenu, setupShellShortcuts, setupThemeSync, ShortcutNavKey
} from './shell-integration';

// 注入隐藏 Chromium 的 Mermaid → SVG 渲染器（不经过 IPC 序列化）
setMermaidRenderer(renderMermaidSvg);

// 测试隔离：允许通过 FCD_USER_DATA 指定独立 userData，避免 E2E 污染真实设置/历史
if (process.env.FCD_USER_DATA) {
  app.setPath('userData', process.env.FCD_USER_DATA);
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let batchNotifier: NotificationAggregator | null = null;
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();
let pendingNav: ShortcutNavKey | null = null;

/** 单实例快捷入口：已有窗口时聚焦并切换页面，否则暂存至窗口创建后应用 */
function applyNav(key: ShortcutNavKey): void {
  if (!mainWindow) { pendingNav = key; return; }
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('shell-nav', key);
}

app.on('second-instance', (_event, commandLine) => {
  const nav = navKeyFromArgv(commandLine);
  if (nav) applyNav(nav);
  else { mainWindow?.show(); mainWindow?.focus(); }
});
// 在任何写盘（initializeLocale 等）之前捕获启动瞬间 settings.json 是否存在，供全新安装判定
const hadSettingsAtStartup = fs.existsSync(getSettingsPath(app.getPath('userData')));
const converter = new FileConverter(renderHtmlToPdf);

const jobQueue = new JobQueue(createWorkerFactory(), renderHtmlToPdf, {
  onJobUpdate: job => {
    if (job.source === 'mini-window') {
      miniWindow.pushProgress({ progress: job.progress, message: job.message });
      return;
    }
    // v3.3 阶段 4：终态事件进入 1500ms 聚合窗口（manual / watch-folder / scheduler / project）
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      batchNotifier?.record({ jobId: job.id, status: job.status, source: job.source } as BatchEvent);
    }
    if (job.source !== 'manual') return;
    mainWindow?.webContents.send('conversion-progress', {
      status: job.status === 'completed' ? 'completed' : job.status === 'failed' ? 'error' : 'converting',
      progress: job.progress,
      message: job.message
    });
  },
  onSnapshot: snapshot => { mainWindow?.webContents.send('jobs-snapshot', snapshot); },
  onSuccess: (job, result) => {
    if (result.outputPath) {
      dispatchPostProcess(app.getPath('userData'), job.inputPath, result.outputPath, job.options.targetFormat);
    }
  }
});
const miniWindow = new MiniWindow(jobQueue);

/** 首次启动按系统语言自动匹配并持久化；已有偏好时永不覆盖用户选择 */
function initializeLocale(): Locale {
  const userDataDir = app.getPath('userData');
  const settings = loadSettings(userDataDir);
  const raw = fs.existsSync(path.join(userDataDir, 'settings.json'))
    ? (() => { try { return JSON.parse(fs.readFileSync(path.join(userDataDir, 'settings.json'), 'utf-8')); } catch { return {}; } })()
    : {};
  if (raw && typeof raw.locale === 'string') {
    return settings.locale;
  }
  const auto = detectLocale(app.getLocale());
  saveSettings(userDataDir, { locale: auto });
  return auto;
}

let currentLocale: Locale = 'zh-CN';
const t = (key: TranslationKey, params?: Record<string, string | number>) => translate(currentLocale, key, params);
batchNotifier = createBatchNotifier({
  t,
  getUserData: () => app.getPath('userData'),
  getMainWindow: () => mainWindow
});

function createTray(): void {
  if (tray && !tray.isDestroyed()) return;
  tray = createAppTray({ t, resolveIcon: resolveAppIcon, getMainWindow: () => mainWindow });
}

const getThemeMode = () => loadSettings(app.getPath('userData')).themeMode;
setupThemeSync({ getThemeMode, getMainWindow: () => mainWindow });

function createWindow() {
  const userDataDir = app.getPath('userData');
  const settings = loadSettings(userDataDir);
  const bounds = settings.windowBounds;
  nativeTheme.themeSource = settings.themeMode;
  mainWindow = new BrowserWindow({
    width: bounds?.width ?? 1080,
    height: bounds?.height ?? 740,
    x: bounds?.x,
    y: bounds?.y,
    minWidth: 880,
    minHeight: 620,
    icon: resolveAppIcon(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141414' : '#f5f5f5',
    webPreferences: {
      sandbox: true,
      webSecurity: true,
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    titleBarStyle: 'hiddenInset',
    // Windows / Linux 隐藏默认英文原生菜单栏（File Edit View Window Help），macOS 保留最小应用菜单
    autoHideMenuBar: process.platform !== 'darwin',
    show: false
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  // 安全基线：禁止渲染进程跳转到非法地址，合法外部 http/https 链接交由系统浏览器打开
  installWindowNavGuards(mainWindow, process.env.NODE_ENV === 'development');

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    if (pendingNav) {
      const nav = pendingNav;
      pendingNav = null;
      applyNav(nav);
    }
  });

  mainWindow.on('close', () => {
    if (mainWindow) {
      saveSettings(app.getPath('userData'), { windowBounds: mainWindow.getBounds() });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const ipcContext: IpcContext = {
  getMainWindow: () => mainWindow,
  converter,
  jobQueue,
  miniWindow,
  getLocale: () => currentLocale,
  setLocale: locale => { currentLocale = locale; },
  t,
  applyThemeMode: mode => applyThemeMode(mode, () => mainWindow),
  refreshTrayMenu: () => refreshTrayMenu(tray, t, () => mainWindow),
  startScheduler: rules => startScheduler(ipcContext, rules),
  hadSettingsAtStartup: () => hadSettingsAtStartup
};

const localApiManager = registerAllIpc(ipcContext);

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  logger.info(app.getPath('userData'), `app started v${app.getVersion()} platform=${process.platform} arch=${process.arch}`);
  // 启动时创建并探测默认保存目录 datas；不可写时输出平滑降级到 downloads
  getCurrentAppDatasInfo();
  currentLocale = initializeLocale();
  // 启动时自动清理 30 天前的历史记录
  loadHistory(app.getPath('userData'));
  // 恢复并发配置与热文件夹规则
  jobQueue.setConcurrency(loadSettings(app.getPath('userData')).concurrency);
  const restoredRules = loadSettings(app.getPath('userData')).watchFolders;
  if (restoredRules.length > 0) {
    const synced = syncWatchers(ipcContext, restoredRules);
    if (synced.errors.length === 0 && synced.applied.length === restoredRules.length) {
      // 全部有效，无需回写
    } else {
      saveSettings(app.getPath('userData'), { watchFolders: synced.applied });
    }
  }
  // v2.8 阶段 4：恢复定时归档任务（仅应用运行期间 60s 轮询，退出不留后台进程）
  startScheduler(ipcContext, loadSettings(app.getPath('userData')).scheduledTasks || []);
  // v3.0 阶段 4：仅当上次显式启用时恢复本地回环 API（默认关闭，零监听）
  if (loadLocalApiState(app.getPath('userData')).enabled) void localApiManager.start();
  createWindow();
  createTray();
  setupShellShortcuts({ t, onNav: applyNav });
  const settings = loadSettings(app.getPath('userData'));
  applyStartupOptions({ argv: process.argv, settings, jobQueue, miniWindow, getMainWindow: () => mainWindow });
  const startupNav = navKeyFromArgv(process.argv);
  if (startupNav) applyNav(startupNav);
});

app.on('will-quit', () => miniWindow.dispose());

app.on('before-quit', () => {
  watchManager.stopAll();
  scheduler.stop();
  void localApiManager.stop();
  jobQueue.shutdown();
  batchNotifier?.dispose();
  cleanupAllZipTempDirs();
  cleanupClipboardTempDir();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
