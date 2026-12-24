/**
 * 系统领域 IPC：设置/主题/语言、系统路径与对话框、诊断日志、备份恢复、右键菜单、版本与能力表。
 */
import { app, dialog, ipcMain, nativeTheme, shell, OpenDialogOptions, SaveDialogOptions } from 'electron';
import * as fs from 'fs';
import { resolveOutputDirFromMode, SUPPORTED_EXTENSIONS } from '../../converter';
import { AppSettings, FolderScanResult, Locale, SystemPaths } from '../../types';
import { loadSettings, saveSettings, shouldShowOnboarding } from '../settings-store';
import { AppDatasInfo, getSystemPathsWithDatas, probeAppDatas } from '../app-datas';
import { scanFolder } from '../folder-scanner';
import { setWindowsContextMenu } from '../context-menu';
import { exportDiagnosticPackage } from '../logger';
import { exportBackup, importBackup } from '../backup-service';
import { captureClipboard, ClipboardPasteResult } from '../clipboard-service';
import { IpcContext } from './context';

let cachedAppDatasInfo: AppDatasInfo | null = null;

/** 每次调用都探测并创建 datas 目录，返回最新可写性；写入前与 getSystemPaths 均复用 */
export function getCurrentAppDatasInfo(): AppDatasInfo {
  cachedAppDatasInfo = probeAppDatas(app.isPackaged, app.getPath('exe'), process.cwd());
  return cachedAppDatasInfo;
}

/** 供其它领域 IPC 读取最近一次探测结果（尚未探测时立即探测） */
export function getAppDatasInfo(): AppDatasInfo {
  return cachedAppDatasInfo || getCurrentAppDatasInfo();
}

/** 组装完整系统路径（含 datas 与可写标记） */
export function currentSystemPaths(): SystemPaths {
  const info = getCurrentAppDatasInfo();
  return getSystemPathsWithDatas(app.getPath('downloads'), app.getPath('desktop'), app.getPath('userData'), info);
}

export function registerSystemIpc(ctx: IpcContext): void {
  /* ========== 文件/目录选择对话框 ========== */

  ipcMain.handle('select-files', async () => {
    const options: OpenDialogOptions = {
      title: ctx.t('dialogSelectFiles'),
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: ctx.t('dialogSelectFiles'), extensions: SUPPORTED_EXTENSIONS.map(ext => ext.slice(1)) }
      ]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);

    return result.filePaths;
  });

  ipcMain.handle('select-zip', async (): Promise<string | undefined> => {
    const options: OpenDialogOptions = {
      title: ctx.t('zipImportTitle'),
      properties: ['openFile'],
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? undefined : result.filePaths[0];
  });

  ipcMain.handle('select-folder', async () => {
    const options: OpenDialogOptions = { title: ctx.t('dialogSelectFolder'), properties: ['openDirectory'] };
    const result = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);

    return result.filePaths[0];
  });

  ipcMain.handle('select-script', async (): Promise<string | undefined> => {
    const options: OpenDialogOptions = {
      title: ctx.t('hookSelectScript'),
      properties: ['openFile'],
      filters: [{ name: ctx.t('hookSelectScript'), extensions: ['sh', 'bat', 'cmd', 'ps1', 'py', 'js', 'exe', 'com'] }]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);
    return result.filePaths[0];
  });

  ipcMain.handle('select-output-dir', async () => {
    const options: OpenDialogOptions = {
      title: ctx.t('dialogSelectOutputDir'),
      properties: ['openDirectory', 'createDirectory']
    };
    const result = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);

    return result.filePaths[0];
  });

  ipcMain.handle('scan-folder', async (_event, folderPath: string): Promise<FolderScanResult> => {
    return scanFolder(folderPath);
  });

  /** v3.4 阶段 1：仅用户主动触发的一次性剪贴板读取，绝不后台轮询 */
  ipcMain.handle('clipboard-paste', async (): Promise<ClipboardPasteResult | null> => {
    return captureClipboard();
  });

  /* ========== 系统路径、能力表与打开操作 ========== */

  ipcMain.handle('get-default-output-dir', async () => {
    const settings = loadSettings(app.getPath('userData'));
    return resolveOutputDirFromMode(settings.outputMode, currentSystemPaths()) || app.getPath('downloads');
  });

  ipcMain.handle('get-system-paths', async (): Promise<SystemPaths> => currentSystemPaths());

  ipcMain.handle('get-capabilities', async () => ({
    capabilityTable: ctx.converter.getCapabilityTable(),
    inputFormats: ctx.converter.getInputFormats(),
    outputFormats: ctx.converter.getOutputFormats()
  }));

  ipcMain.handle('open-file', async (_event, filePath: string) => {
    await shell.openPath(filePath);
  });

  ipcMain.handle('open-folder', async (_event, folderPath: string) => {
    await shell.openPath(folderPath);
  });

  ipcMain.handle('show-item-in-folder', async (_event, filePath: string) => {
    shell.showItemInFolder(filePath);
  });

  /* ========== 设置、主题、语言、版本 ========== */

  ipcMain.handle('get-settings', async (): Promise<AppSettings> => {
    return loadSettings(app.getPath('userData'));
  });

  ipcMain.handle('update-settings', async (_event, patch: Partial<AppSettings>): Promise<AppSettings> => {
    const next = saveSettings(app.getPath('userData'), patch);
    if (patch.scheduledTasks) ctx.startScheduler(patch.scheduledTasks);
    if (patch.concurrency) ctx.jobQueue.setConcurrency(patch.concurrency);
    if (patch.themeMode) ctx.applyThemeMode(patch.themeMode);
    if ('miniWindowShortcut' in patch) {
      const res = ctx.miniWindow.setShortcut(patch.miniWindowShortcut);
      ctx.getMainWindow()?.webContents.send('mini-shortcut-status', res);
    }
    if ('contextMenuEnabled' in patch) {
      const res = setWindowsContextMenu(patch.contextMenuEnabled === true, app.getPath('exe'));
      ctx.getMainWindow()?.webContents.send('context-menu-status', res);
    }
    if (patch.locale && patch.locale !== ctx.getLocale()) {
      ctx.setLocale(patch.locale);
      ctx.refreshTrayMenu();
    }
    return next;
  });

  ipcMain.handle('get-theme', async (): Promise<{ mode: AppSettings['themeMode']; resolved: 'light' | 'dark' }> => ({
    mode: loadSettings(app.getPath('userData')).themeMode,
    resolved: nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  }));

  ipcMain.handle('get-locale', async (): Promise<Locale> => ctx.getLocale());
  ipcMain.handle('get-app-version', async (): Promise<string> => app.getVersion());

  /** v3.0 阶段 1：仅全新安装（启动瞬间无 settings.json）且未完成引导时返回 shouldShow: true */
  ipcMain.handle('get-onboarding-state', async (): Promise<{ shouldShow: boolean }> => {
    const saved = loadSettings(app.getPath('userData'));
    return { shouldShow: shouldShowOnboarding(ctx.hadSettingsAtStartup(), saved.onboardingCompleted) };
  });

  /* ========== v2.2 阶段 4：诊断日志与配置备份 ========== */

  ipcMain.handle('export-diagnostics', async () => {
    const userDataDir = app.getPath('userData');
    const opts: SaveDialogOptions = {
      title: ctx.t('dialogExportDiagnostics'),
      defaultPath: `diagnostics-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.zip`,
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showSaveDialog(ctx.getMainWindow()!, opts)
      : await dialog.showSaveDialog(opts);
    if (result.canceled || !result.filePath) return undefined;
    return exportDiagnosticPackage({
      userDataDir,
      version: app.getVersion(),
      workerStatus: { concurrency: ctx.jobQueue.concurrency, jobs: ctx.jobQueue.listJobs().length }
    }, result.filePath);
  });

  ipcMain.handle('export-backup', async () => {
    const userDataDir = app.getPath('userData');
    const opts: SaveDialogOptions = {
      title: ctx.t('dialogExportBackup'),
      defaultPath: `fcd-backup-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.zip`,
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showSaveDialog(ctx.getMainWindow()!, opts)
      : await dialog.showSaveDialog(opts);
    if (result.canceled || !result.filePath) return undefined;
    return exportBackup(userDataDir, result.filePath);
  });

  ipcMain.handle('import-backup', async () => {
    const userDataDir = app.getPath('userData');
    const opts: OpenDialogOptions = {
      title: ctx.t('dialogImportBackup'),
      properties: ['openFile'],
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, opts)
      : await dialog.showOpenDialog(opts);
    if (result.canceled || !result.filePaths[0]) return undefined;
    const res = await importBackup(userDataDir, fs.readFileSync(result.filePaths[0]));
    if (res.ok) {
      ctx.setLocale(loadSettings(userDataDir).locale);
      ctx.applyThemeMode(loadSettings(userDataDir).themeMode);
      ctx.jobQueue.setConcurrency(loadSettings(userDataDir).concurrency);
      ctx.refreshTrayMenu();
    }
    return res;
  });
}
