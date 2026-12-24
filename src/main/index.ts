import { app, BrowserWindow, Menu, Tray, nativeImage, nativeTheme } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { FileConverter } from '../converter';
import { Locale, AppSettings } from '../types';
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

// 注入隐藏 Chromium 的 Mermaid → SVG 渲染器（不经过 IPC 序列化）
setMermaidRenderer(renderMermaidSvg);

// 测试隔离：允许通过 FCD_USER_DATA 指定独立 userData，避免 E2E 污染真实设置/历史
if (process.env.FCD_USER_DATA) {
  app.setPath('userData', process.env.FCD_USER_DATA);
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
// 在任何写盘（initializeLocale 等）之前捕获启动瞬间 settings.json 是否存在，供全新安装判定
const hadSettingsAtStartup = fs.existsSync(getSettingsPath(app.getPath('userData')));
const converter = new FileConverter(renderHtmlToPdf);

const jobQueue = new JobQueue(createWorkerFactory(), renderHtmlToPdf, {
  onJobUpdate: job => {
    if (job.source === 'mini-window') {
      miniWindow.pushProgress({ progress: job.progress, message: job.message });
      return;
    }
    if (job.source !== 'manual') return;
    mainWindow?.webContents.send('conversion-progress', {
      status: job.status === 'completed' ? 'completed' : job.status === 'failed' ? 'error' : 'converting',
      progress: job.progress,
      message: job.message
    });
  },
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

function refreshTrayMenu(): void {
  if (!tray || tray.isDestroyed()) return;
  tray.setToolTip(t('appTitle'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('trayShow'), click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { type: 'separator' },
    { label: t('trayQuit'), click: () => app.quit() }
  ]));
}

function createTray(): void {
  if (tray && !tray.isDestroyed()) return;
  // 内联 16x16 PNG，避免依赖外部图标文件导致托盘不显示
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAK0lEQVR42mNk+M9QzwAEjDAGRhgHIzAORmAYjMA4GIFhMALLwCoMBgB09Q0Bq1fK7wAAAABJRU5ErkJggg=='
  );
  tray = new Tray(icon);
  tray.setToolTip(t('appTitle'));
  tray.on('double-click', () => { mainWindow?.show(); mainWindow?.focus(); });
  refreshTrayMenu();
}

/** 将 UI 主题模式同步到 Electron nativeTheme 并向渲染进程推送解析后的主题 */
function applyThemeMode(mode: AppSettings['themeMode']): void {
  nativeTheme.themeSource = mode;
  const resolved = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  mainWindow?.webContents.send('theme-changed', { mode, resolved });
}

nativeTheme.on('updated', () => {
  const mode = loadSettings(app.getPath('userData')).themeMode;
  mainWindow?.webContents.send('theme-changed', {
    mode,
    resolved: nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  });
});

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
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141414' : '#f5f5f5',
    webPreferences: {
      sandbox: true,
      webSecurity: true,
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    titleBarStyle: 'hiddenInset',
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
  applyThemeMode,
  refreshTrayMenu,
  startScheduler: rules => startScheduler(ipcContext, rules),
  hadSettingsAtStartup: () => hadSettingsAtStartup
};

const localApiManager = registerAllIpc(ipcContext);

app.whenReady().then(() => {
  logger.info(app.getPath('userData'), `app started v${app.getVersion()} platform=${process.platform} arch=${process.arch}`);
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

  // 可选系统集成：恢复迷你悬浮窗快捷键
  const settings = loadSettings(app.getPath('userData'));
  if (settings.miniWindowShortcut) {
    const res = miniWindow.setShortcut(settings.miniWindowShortcut);
    if (!res.ok) mainWindow?.webContents.send('mini-shortcut-status', res);
  }
  // Windows 右键菜单传入的文件路径：--convert "<path>"
  const convertIndex = process.argv.indexOf('--convert');
  if (convertIndex >= 0 && process.argv[convertIndex + 1]) {
    const input = process.argv[convertIndex + 1];
    jobQueue.submit({
      source: 'manual',
      inputPath: input,
      options: { targetFormat: settings.lastTargetFormat, conflictStrategy: settings.conflictStrategy }
    });
  }
});

app.on('will-quit', () => {
  miniWindow.dispose();
});

app.on('before-quit', () => {
  watchManager.stopAll();
  scheduler.stop();
  void localApiManager.stop();
  jobQueue.shutdown();
  cleanupAllZipTempDirs();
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
