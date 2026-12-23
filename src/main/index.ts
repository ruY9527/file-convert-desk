import { app, BrowserWindow, ipcMain, dialog, shell, Menu, Tray, nativeImage, safeStorage, Notification, nativeTheme, OpenDialogOptions, SaveDialogOptions } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { FileConverter, SUPPORTED_EXTENSIONS, detectFormat } from '../converter';
import { AiTask, AppSettings, CompressionPreset, ConversionOptions, ConversionPreset, ConversionResult, EncryptPdfOptions, FileFormat, FolderScanResult, HistoryEntry, ImagesToPdfOptions, Locale, PageSpec, PdfCompressResult, PdfMetadata, PdfSplitMode, PdfToImageOptions, PdfToImageResult, PdfWatermarkOptions, PreviewContent, SystemPaths, WatchFolderRule, createFileInfo } from '../types';
import { detectLocale, translate, TranslationKey } from '../i18n';
import { renderHtmlToPdf } from './pdf-renderer';
import { loadSettings, saveSettings } from './settings-store';
import { scanFolder } from './folder-scanner';
import { addHistory, clearHistory, loadHistory, removeHistory, updateHistoryMeta, exportHistory } from './history-store';
import {
  inspectZip, createZipTempDir, cleanupZipTempDir, ZipInspection
} from './archive-service';
import { parseEmlFile, exportEmlAttachments, safeAttachmentName } from '../converter/eml-converter';
import { fetchWebPage } from './url-fetcher';
import { SchedulerManager, isScheduleRuleValid, ScheduleTickResult } from './scheduler';
import { readPreviewContent, renderPdfThumbnails } from './preview-service';
import {
  deletePreset, exportPresets, importPresets, listPresets, renamePreset, savePreset,
  PresetImportResult
} from './preset-store';
import {
  AI_MAX_INPUT_BYTES, AI_TEXT_EXTENSIONS, isAiEnabled, requestAiCompletion, testAiConnection
} from './ai-service';
import { WatchManager, isRuleValid } from './watch-folder';
import {
  addPageNumbersToPdf, addWatermark, decryptPdf, detectBlankPages, encryptPdf, getPdfMetadata,
  mergePdfs, nUpPdf, organizePdf, splitPdf, splitPdfByOutline, stripPdfMetadata, updatePdfMetadata
} from '../converter/pdf-tools';
import { renderWatermarkPng } from './watermark-renderer';
import { exportPdfToImages } from '../converter/pdf-image-exporter';
import { imagesToPdf } from '../converter/image-to-pdf';
import { compressPdf } from '../converter/pdf-compressor';
import { setMermaidRenderer } from '../converter/markdown-rich';
import { renderMermaidSvg } from './mermaid-renderer';
import { readTextWithEncoding } from '../converter/text-encoding';
import { exportRedactedFile, MAX_SCAN_CHARS, RedactMatch, RedactRuleConfig, scanSensitiveText } from '../converter/redact-service';
import { exportEditedContent, MAX_EDIT_BYTES } from './edit-service';
import { annotatePdf, PdfAnnotation } from '../converter/pdf-annotate';
import { deleteSignature, importSignature, listSignatures, renameSignature, saveSignature } from './signature-store';
import { runPostProcessHook } from './hook-runner';
import { LocalStats, readLocalStats } from './local-stats';
import { analyzeDocuments, exportStatsCsv, exportStatsMarkdown } from '../converter/doc-stats';
import { splitDocumentFile, mergeDocumentFiles, findAvailableOutputPath, DocSplitMode, MergeOptions } from '../converter/doc-split-merge';
import { extractDocText } from '../converter/doc-text';
import { diffDocuments, renderDiffReportHtml, DocDiffResult, DiffOptions } from '../converter/doc-diff';
import {
  DEFAULT_OCR_THRESHOLD, DEFAULT_OCR_LANGUAGE, deleteOcrLanguage, importOcrLanguage,
  listOcrLanguages, OcrResult, OcrRunOptions, runOcr
} from '../converter/ocr-service';

// 注入隐藏 Chromium 的 Mermaid → SVG 渲染器（不经过 IPC 序列化）
setMermaidRenderer(renderMermaidSvg);

// 测试隔离：允许通过 FCD_USER_DATA 指定独立 userData，避免 E2E 污染真实设置/历史
if (process.env.FCD_USER_DATA) {
  app.setPath('userData', process.env.FCD_USER_DATA);
}
import { mergeOutputsToSinglePdf, packOutputsToZip } from './post-process';
import { runPdfPipeline, PdfPipelineOptions } from './pdf-pipeline';
import { logger, exportDiagnosticPackage } from './logger';
import { exportBackup, importBackup } from './backup-service';
import { JobQueue } from './job-queue';
import { createWorkerFactory } from './worker-factory';
import { MiniWindow } from './mini-window';
import { setWindowsContextMenu } from './context-menu';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
/** v2.8：当前活动 .zip 临时解压目录集合，退出前统一清理 */
const zipTempDirs = new Set<string>();
function cleanupAllZipTempDirs(): void {
  for (const dir of Array.from(zipTempDirs)) cleanupZipTempDir(dir);
  zipTempDirs.clear();
}
const converter = new FileConverter(renderHtmlToPdf);
const watchManager = new WatchManager();
const scheduler = new SchedulerManager();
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
    const userDataDir = app.getPath('userData');
    const hook = loadSettings(userDataDir).postProcessHook;
    if (!hook?.enabled || !result.outputPath) return;
    void runPostProcessHook(
      hook,
      result.outputPath,
      job.inputPath,
      job.options.targetFormat,
      message => logger.info(userDataDir, message)
    );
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

/** 从设置中解密 API Key；safeStorage 不可用时返回 undefined */
function decryptApiKey(): string | undefined {
  const encrypted = loadSettings(app.getPath('userData')).aiConfig.apiKeyEncrypted;
  if (!encrypted) return undefined;
  if (!safeStorage.isEncryptionAvailable()) return undefined;
  try {
    return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
  } catch (error) {
    console.error('解密 AI 密钥失败:', error);
    return undefined;
  }
}

/** 系统通知：核心转换流程不依赖其成功 */
function notify(title: string, body: string): void {
  try {
    if (Notification.isSupported()) new Notification({ title, body }).show();
  } catch (error) {
    console.error('发送系统通知失败:', error);
  }
}

/** 热文件夹命中文件后自动转换（写历史 + 系统通知，不弹窗阻塞） */
async function handleWatchFile(ruleId: string, filePath: string): Promise<void> {
  const userDataDir = app.getPath('userData');
  const settings = loadSettings(userDataDir);
  const rule = settings.watchFolders.find(item => item.id === ruleId);
  if (!rule || !rule.enabled) return;
  const preset = listPresets(userDataDir).find(item => item.id === rule.presetId);
  const options: ConversionOptions = {
    ...(preset?.options || {}),
    targetFormat: preset?.targetFormat || settings.lastTargetFormat,
    outputDir: rule.outputDir,
    conflictStrategy: settings.conflictStrategy,
    pageSize: settings.pageSize,
    margins: settings.margins,
    pdfTheme: settings.pdfTheme,
    pageOrientation: settings.defaultOrientation
  };
  const startedAt = Date.now();
  const fileName = path.basename(filePath);
  try {
    const result = await jobQueue.submit({ source: 'watch-folder', inputPath: filePath, options }).done;
    addHistory(userDataDir, {
      id: `${Date.now()}-watch-${Math.random().toString(36).slice(2, 8)}`,
      sourcePath: filePath,
      sourceName: fileName,
      sourceFormat: detectFormat(filePath),
      targetFormat: options.targetFormat,
      outputPath: result.outputPath,
      status: result.success ? 'success' : 'error',
      error: result.error,
      duration: Date.now() - startedAt,
      createdAt: new Date().toISOString(),
      schemaVersion: 2
    });
    if (result.success) {
      notify(t('watcherNotifySuccess', { name: fileName }), result.outputPath || '');
    } else {
      notify(t('watcherNotifyError', { name: fileName }), result.error || '');
    }
    mainWindow?.webContents.send('history-updated');
  } catch (error) {
    logger.error(userDataDir, `watch convert failed: ${error instanceof Error ? error.message : String(error)}`);
    // 系统通知仅展示面向用户的提示，不暴露堆栈或绝对路径
    notify(t('watcherNotifyError', { name: fileName }), t('errGeneric'));
  }
}

/** 按规则列表启动/停止热文件夹监听，返回实际生效的规则与错误提示 */
function syncWatchers(rules: WatchFolderRule[]): { applied: WatchFolderRule[]; errors: string[] } {
  const applied: WatchFolderRule[] = [];
  const errors: string[] = [];
  const activeIds = new Set<string>();

  for (const raw of rules) {
    const rule: WatchFolderRule = { ...raw };
    if (!rule.enabled) {
      applied.push(rule);
      continue;
    }
    const validation = isRuleValid(rule);
    if (!validation.valid) {
      errors.push(t('watcherInvalid', { reason: validation.reason || '' }));
      applied.push({ ...rule, enabled: false });
      continue;
    }
    const result = watchManager.start(rule, event => {
      void handleWatchFile(event.ruleId, event.filePath);
    });
    if (!result.started) {
      errors.push(t('watcherInvalid', { reason: result.reason || '' }));
      applied.push({ ...rule, enabled: false });
      continue;
    }
    activeIds.add(rule.id);
    applied.push(rule);
  }

  for (const ruleId of watchManager.getActiveRuleIds()) {
    if (!activeIds.has(ruleId)) watchManager.stop(ruleId);
  }
  return { applied, errors };
}

/** 定时归档轮询回调：仅提交新增/改文件到共享 JobQueue，并回写 lastRunAt */
function handleScheduleTick(results: ScheduleTickResult[]): void {
  const current = loadSettings(app.getPath('userData'));
  const rules = current.scheduledTasks || [];
  const patchById = new Map<string, string>();
  for (const result of results) {
    if (!result.due) continue;
    const rule = rules.find(item => item.id === result.ruleId);
    if (rule && result.lastRunAt) patchById.set(rule.id, result.lastRunAt);
    if (!rule || !isScheduleRuleValid(rule).valid || result.files.length === 0) continue;
    const preset = listPresets(app.getPath('userData')).find(item => item.id === rule.presetId);
    const targetFormat = preset?.targetFormat || current.lastTargetFormat;
    for (const filePath of result.files) {
      jobQueue.submit({
        source: 'scheduler',
        inputPath: filePath,
        options: {
          ...(preset?.options || {}),
          targetFormat,
          outputDir: rule.outputDir,
          conflictStrategy: current.conflictStrategy
        }
      });
    }
  }
  if (patchById.size > 0) {
    saveSettings(app.getPath('userData'), {
      scheduledTasks: rules.map(rule => patchById.has(rule.id)
        ? { ...rule, lastRunAt: patchById.get(rule.id) }
        : rule)
    });
  }
}

function startScheduler(rules: import('../types').ScheduledTaskRule[]): void {
  const enabled = rules.filter(rule => isScheduleRuleValid(rule).valid);
  scheduler.start(enabled, handleScheduleTick);
}

app.whenReady().then(() => {
  logger.info(app.getPath('userData'), `app started v${app.getVersion()} platform=${process.platform} arch=${process.arch}`);
  currentLocale = initializeLocale();
  // 启动时自动清理 30 天前的历史记录
  loadHistory(app.getPath('userData'));
  // 恢复并发配置与热文件夹规则
  jobQueue.setConcurrency(loadSettings(app.getPath('userData')).concurrency);
  const restoredRules = loadSettings(app.getPath('userData')).watchFolders;
  if (restoredRules.length > 0) {
    const synced = syncWatchers(restoredRules);
    if (synced.errors.length === 0 && synced.applied.length === restoredRules.length) {
      // 全部有效，无需回写
    } else {
      saveSettings(app.getPath('userData'), { watchFolders: synced.applied });
    }
  }
  // v2.8 阶段 4：恢复定时归档任务（仅应用运行期间 60s 轮询，退出不留后台进程）
  startScheduler(loadSettings(app.getPath('userData')).scheduledTasks || []);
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

ipcMain.handle('select-files', async () => {
  const options: OpenDialogOptions = {
    title: t('dialogSelectFiles'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: t('dialogSelectFiles'), extensions: SUPPORTED_EXTENSIONS.map(ext => ext.slice(1)) }
    ]
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);

  return result.filePaths;
});

ipcMain.handle('select-zip', async (): Promise<string | undefined> => {
  const options: OpenDialogOptions = {
    title: t('zipImportTitle'),
    properties: ['openFile'],
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? undefined : result.filePaths[0];
});

ipcMain.handle('select-folder', async () => {
  const options: OpenDialogOptions = { title: t('dialogSelectFolder'), properties: ['openDirectory'] };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);

  return result.filePaths[0];
});

ipcMain.handle('scan-folder', async (_event, folderPath: string): Promise<FolderScanResult> => {
  return scanFolder(folderPath);
});

ipcMain.handle('select-script', async (): Promise<string | undefined> => {
  const options: OpenDialogOptions = {
    title: t('hookSelectScript'),
    properties: ['openFile'],
    filters: [{ name: t('hookSelectScript'), extensions: ['sh', 'bat', 'cmd', 'ps1', 'py', 'js', 'exe', 'com'] }]
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  return result.filePaths[0];
});

ipcMain.handle('select-output-dir', async () => {
  const options: OpenDialogOptions = {
    title: t('dialogSelectOutputDir'),
    properties: ['openDirectory', 'createDirectory']
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);

  return result.filePaths[0];
});

ipcMain.handle('get-default-output-dir', async () => {
  return app.getPath('downloads');
});

ipcMain.handle('get-system-paths', async (): Promise<SystemPaths> => ({
  downloads: app.getPath('downloads'),
  desktop: app.getPath('desktop'),
  userData: app.getPath('userData')
}));

ipcMain.handle('get-capabilities', async () => ({
  capabilityTable: converter.getCapabilityTable(),
  inputFormats: converter.getInputFormats(),
  outputFormats: converter.getOutputFormats()
}));

ipcMain.handle('get-settings', async (): Promise<AppSettings> => {
  return loadSettings(app.getPath('userData'));
});

ipcMain.handle('update-settings', async (_event, patch: Partial<AppSettings>): Promise<AppSettings> => {
  const next = saveSettings(app.getPath('userData'), patch);
  if (patch.scheduledTasks) startScheduler(patch.scheduledTasks);
  if (patch.concurrency) jobQueue.setConcurrency(patch.concurrency);
  if (patch.themeMode) applyThemeMode(patch.themeMode);
  if ('miniWindowShortcut' in patch) {
    const res = miniWindow.setShortcut(patch.miniWindowShortcut);
    mainWindow?.webContents.send('mini-shortcut-status', res);
  }
  if ('contextMenuEnabled' in patch) {
    const res = setWindowsContextMenu(patch.contextMenuEnabled === true, app.getPath('exe'));
    mainWindow?.webContents.send('context-menu-status', res);
  }
  if (patch.locale && patch.locale !== currentLocale) {
    currentLocale = patch.locale;
    refreshTrayMenu();
    if (tray && !tray.isDestroyed()) tray.setToolTip(t('appTitle'));
  }
  return next;
});

ipcMain.handle('get-theme', async (): Promise<{ mode: AppSettings['themeMode']; resolved: 'light' | 'dark' }> => ({
  mode: loadSettings(app.getPath('userData')).themeMode,
  resolved: nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}));

ipcMain.handle('get-locale', async (): Promise<Locale> => currentLocale);
ipcMain.handle('get-app-version', async (): Promise<string> => app.getVersion());

ipcMain.handle('get-presets', async (): Promise<ConversionPreset[]> => {
  return listPresets(app.getPath('userData'));
});

ipcMain.handle('save-preset', async (_event, data: unknown): Promise<ConversionPreset[]> => {
  return savePreset(app.getPath('userData'), data);
});

ipcMain.handle('rename-preset', async (_event, id: string, name: string): Promise<ConversionPreset[]> => {
  return renamePreset(app.getPath('userData'), id, name);
});

ipcMain.handle('delete-preset', async (_event, id: string): Promise<ConversionPreset[]> => {
  return deletePreset(app.getPath('userData'), id);
});

ipcMain.handle('export-presets', async (): Promise<string | undefined> => {
  const options: SaveDialogOptions = {
    title: t('dialogExportPresets'),
    defaultPath: 'presets.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  };
  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return undefined;
  fs.writeFileSync(result.filePath, exportPresets(app.getPath('userData')), 'utf-8');
  return result.filePath;
});

ipcMain.handle('import-presets', async (): Promise<PresetImportResult & { presets: ConversionPreset[] } | undefined> => {
  const options: OpenDialogOptions = {
    title: t('presetImport'),
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths[0]) return undefined;
  const json = fs.readFileSync(result.filePaths[0], 'utf-8');
  return importPresets(app.getPath('userData'), json);
});

ipcMain.handle('convert-file', async (_event, inputPath: string, options: ConversionOptions) => {
  const { jobId, done } = jobQueue.submit({ source: 'manual', inputPath, options });
  const result = await done;
  return { ...result, jobId };
});

ipcMain.handle('job-cancel', async (_event, jobId: string): Promise<boolean> => jobQueue.cancelJob(jobId));
ipcMain.handle('job-status', async (_event, jobId: string) => jobQueue.getJob(jobId));
ipcMain.handle('job-list', async () => jobQueue.listJobs());

ipcMain.handle('get-file-info', async (event, filePath: string) => {
  try {
    const stats = fs.statSync(filePath);
    const format = detectFormat(filePath);

    return createFileInfo(filePath, path.basename(filePath), format, stats.size);
  } catch (error) {
    throw error instanceof Error ? error : new Error('无法读取文件信息');
  }
});

ipcMain.handle('open-file', async (event, filePath: string) => {
  await shell.openPath(filePath);
});

ipcMain.handle('open-folder', async (event, folderPath: string) => {
  await shell.openPath(folderPath);
});

ipcMain.handle('show-item-in-folder', async (event, filePath: string) => {
  shell.showItemInFolder(filePath);
});

ipcMain.handle('read-preview-content', async (_event, filePath: string): Promise<PreviewContent> => {
  return readPreviewContent(filePath);
});

/** 另存为文件选择框，供脱敏副本与轻量编辑另存使用 */
ipcMain.handle('select-save-path', async (
  _event, defaultName: string, extensions?: string[]
): Promise<string | undefined> => {
  const options: SaveDialogOptions = {
    title: t('dialogSelectSavePath'),
    defaultPath: defaultName,
    filters: extensions && extensions.length > 0 ? [{ name: t('dialogSelectFiles'), extensions }] : undefined
  };
  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options);
  return result.canceled ? undefined : result.filePath;
});

/* ========== v2.5 阶段 1：离线隐私脱敏 ========== */

ipcMain.handle('redact-scan', async (
  _event, filePath: string, rules: RedactRuleConfig
): Promise<{ text: string; matches: RedactMatch[]; truncated: boolean }> => {
  const stat = fs.statSync(filePath);
  if (stat.size > 5 * 1024 * 1024) {
    throw new Error('文件超过 5 MB 上限，暂不支持文本脱敏扫描');
  }
  const text = readTextWithEncoding(filePath);
  const truncated = text.length > MAX_SCAN_CHARS;
  return { text: truncated ? text.slice(0, MAX_SCAN_CHARS) : text, matches: scanSensitiveText(text, rules), truncated };
});

ipcMain.handle('redact-apply', async (
  _event, filePath: string, matches: RedactMatch[], outputPath?: string
): Promise<string> => exportRedactedFile(filePath, matches, readTextWithEncoding, outputPath));

/* ========== v2.5 阶段 2：Markdown / 文本轻量编辑与重导出 ========== */

ipcMain.handle('edit-read', async (
  _event, filePath: string
): Promise<{ content: string; truncated: boolean }> => {
  const stat = fs.statSync(filePath);
  if (stat.size > MAX_EDIT_BYTES) throw new Error('文件超过 10 MB 上限，暂不支持在线编辑');
  const content = readTextWithEncoding(filePath);
  return { content, truncated: false };
});

ipcMain.handle('edit-save', async (_event, filePath: string, content: string): Promise<void> => {
  if (Buffer.byteLength(content, 'utf-8') > MAX_EDIT_BYTES) throw new Error('内容超过 10 MB 上限，无法保存');
  fs.writeFileSync(filePath, content, 'utf-8');
});

ipcMain.handle('edit-export', async (
  _event, sourcePath: string, content: string, targetFormat: 'pdf' | 'docx' | 'html', outputPath: string
): Promise<ConversionResult> => exportEditedContent(
  { sourcePath, content, targetFormat, outputPath },
  (inputPath, options) => converter.convert(inputPath, options)
));

/* ========== v2.7 阶段 1：批量字数统计 + 长文档拆合 ========== */

ipcMain.handle('doc-stats-analyze', async (_event, filePaths: string[]) => {
  return analyzeDocuments(filePaths);
});

ipcMain.handle('doc-stats-export', async (
  _event, filePaths: string[], format: 'csv' | 'md', outputPath: string
): Promise<string> => {
  const summary = await analyzeDocuments(filePaths);
  const content = format === 'csv' ? exportStatsCsv(summary) : exportStatsMarkdown(summary);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, content, 'utf-8');
  return outputPath;
});

ipcMain.handle('doc-split', async (
  _event, filePath: string, outputDir: string, mode: DocSplitMode
): Promise<string[]> => splitDocumentFile(filePath, outputDir, mode));

ipcMain.handle('doc-merge', async (
  _event, filePaths: string[], outputPath: string, options: MergeOptions
): Promise<string> => mergeDocumentFiles(filePaths, outputPath, options));

/** 跨格式纯文本提取，供文档 Diff 与共享读取使用 */
ipcMain.handle('doc-extract-text', async (_event, filePath: string) => extractDocText(filePath));

/* ========== v2.7 阶段 2：两份文档差异对比 ========== */

ipcMain.handle('doc-diff', async (
  _event, leftPath: string, rightPath: string, options: DiffOptions
): Promise<DocDiffResult> => diffDocuments(leftPath, rightPath, options));

ipcMain.handle('doc-diff-export', async (
  _event, result: DocDiffResult, leftName: string, rightName: string,
  format: 'html' | 'pdf', outputPath: string
): Promise<string> => {
  const html = renderDiffReportHtml(result, leftName, rightName);
  if (format === 'html') {
    fs.writeFileSync(outputPath, html, 'utf-8');
    return outputPath;
  }
  const pdf = await renderHtmlToPdf(html, { targetFormat: 'pdf', margins: 'narrow', pageOrientation: 'landscape' });
  fs.writeFileSync(outputPath, pdf);
  return outputPath;
});

/* ========== v2.7 阶段 3：OCR 低置信度校对 ========== */

const getOcrCacheDir = () => path.join(app.getPath('userData'), 'ocr-languages');

ipcMain.handle('ocr-languages-list', async () => listOcrLanguages(getOcrCacheDir()));

ipcMain.handle('ocr-language-import', async () => {
  const options: OpenDialogOptions = {
    title: '导入 OCR 语言包 (.traineddata)',
    properties: ['openFile'],
    filters: [{ name: 'Tesseract 语言包', extensions: ['traineddata'] }]
  };
  const picked = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  if (picked.canceled || picked.filePaths.length === 0) return undefined;
  return importOcrLanguage(getOcrCacheDir(), picked.filePaths[0]);
});

ipcMain.handle('ocr-language-delete', async (_event, code: string) => {
  deleteOcrLanguage(getOcrCacheDir(), code);
});

ipcMain.handle('ocr-run', async (
  _event, imagePath: string, options: OcrRunOptions = {}
): Promise<{ result: OcrResult; outputPath: string }> => {
  const result = await runOcr(imagePath, {
    ...options,
    cachePath: getOcrCacheDir(),
    language: options.language || DEFAULT_OCR_LANGUAGE,
    threshold: options.threshold ?? DEFAULT_OCR_THRESHOLD
  });
  const base = path.basename(imagePath, path.extname(imagePath));
  const target = findAvailableOutputPath(path.join(path.dirname(imagePath), `${base}-ocr.txt`));
  fs.writeFileSync(target, result.text, 'utf-8');
  return { result, outputPath: target };
});

/* ========== v2.5 阶段 3：PDF 签名、印章、真实打码与文字标注 ========== */

ipcMain.handle('pdf-annotate', async (
  _event, inputPath: string, outputPath: string, annotations: PdfAnnotation[]
): Promise<string> => annotatePdf(inputPath, outputPath, annotations));

ipcMain.handle('pdf-page-count', async (_event, inputPath: string): Promise<number> => {
  const { PDFDocument } = await import('pdf-lib');
  return (await PDFDocument.load(fs.readFileSync(inputPath))).getPageCount();
});

ipcMain.handle('signature-list', async () => listSignatures(app.getPath('userData')));
ipcMain.handle('signature-save', async (_event, name: string, pngDataUrl: string) =>
  saveSignature(app.getPath('userData'), name, pngDataUrl));
ipcMain.handle('signature-import', async (_event, sourcePath: string, name?: string) =>
  importSignature(app.getPath('userData'), sourcePath, name));
ipcMain.handle('signature-rename', async (_event, id: string, name: string) =>
  renameSignature(app.getPath('userData'), id, name));
ipcMain.handle('signature-delete', async (_event, id: string) =>
  deleteSignature(app.getPath('userData'), id));

ipcMain.handle('get-history', async (): Promise<HistoryEntry[]> => {
  return loadHistory(app.getPath('userData'));
});

/** 首页快捷工作台：纯本地统计（零网络请求、零遥测） */
ipcMain.handle('get-local-stats', async (): Promise<LocalStats> => {
  return readLocalStats(app.getPath('userData'));
});

ipcMain.handle('add-history', async (_event, entry: HistoryEntry): Promise<HistoryEntry[]> => {
  return addHistory(app.getPath('userData'), entry);
});

ipcMain.handle('remove-history', async (_event, id: string): Promise<HistoryEntry[]> => {
  return removeHistory(app.getPath('userData'), id);
});

ipcMain.handle('clear-history', async (): Promise<HistoryEntry[]> => {
  return clearHistory(app.getPath('userData'));
});

ipcMain.handle('update-history-meta', async (
  _event, id: string, patch: { starred?: boolean; tags?: string[]; note?: string }
): Promise<HistoryEntry[]> => {
  return updateHistoryMeta(app.getPath('userData'), id, patch);
});

ipcMain.handle('export-history', async (
  _event, format: 'csv' | 'json'
): Promise<string | undefined> => {
  const { content } = exportHistory(app.getPath('userData'), format);
  const ext = format === 'csv' ? 'csv' : 'json';
  const options: SaveDialogOptions = {
    title: t('historyExport'),
    defaultPath: `conversion-history.${ext}`,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  };
  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return undefined;
  fs.writeFileSync(result.filePath, content, 'utf-8');
  return result.filePath;
});

/* ========== v2.8 阶段 1：.zip 压缩包安全解压与直转 ========== */
ipcMain.handle('inspect-zip', async (_event, zipPath: string): Promise<ZipInspection> => {
  // 每次检查新的压缩包前清理旧的临时目录，避免累积残留
  cleanupAllZipTempDirs();
  const tempDir = createZipTempDir();
  zipTempDirs.add(tempDir);
  try {
    return await inspectZip(zipPath, tempDir);
  } catch (error) {
    cleanupZipTempDir(tempDir);
    zipTempDirs.delete(tempDir);
    throw error;
  }
});

ipcMain.handle('zip-cleanup', async (_event, tempDir: string): Promise<void> => {
  cleanupZipTempDir(tempDir);
  zipTempDirs.delete(tempDir);
});

/* ========== v2.8 阶段 2：.eml 附件导出与主动 URL 离线保存 ========== */
ipcMain.handle('eml-inspect', async (_event, filePath: string) => {
  const parsed = await parseEmlFile(filePath);
  return {
    subject: parsed.subject,
    from: parsed.from,
    to: parsed.to,
    cc: parsed.cc,
    date: parsed.date,
    attachments: parsed.attachments
  };
});

ipcMain.handle('eml-export-attachments', async (_event, filePath: string): Promise<string[]> => {
  const base = filePath.slice(0, filePath.length - path.extname(filePath).length);
  const outDir = `${base}_attachments`;
  const written = await exportEmlAttachments(filePath, outDir);
  return written;
});

ipcMain.handle('url-fetch-convert', async (
  _event, rawUrl: string, targetFormat: FileFormat
): Promise<{ outputPath: string; title: string; bytes: number }> => {
  const page = await fetchWebPage(rawUrl);
  const tempHtml = path.join(os.tmpdir(), `fcd-url-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tempHtml, page.html, 'utf-8');
  try {
    const titleFile = safeAttachmentName(page.title.replace(/[\\/]/g, '_')).replace(/\.html?$/i, '') || '网页归档';
    const settings = loadSettings(app.getPath('userData'));
    const outputDir = settings.outputMode === 'downloads'
      ? app.getPath('downloads')
      : settings.outputMode === 'desktop'
        ? app.getPath('desktop')
        : settings.customOutputDir || app.getPath('downloads');
    const result = await converter.convert(tempHtml, {
      targetFormat,
      outputDir,
      filename: titleFile,
      conflictStrategy: settings.conflictStrategy,
      epubMeta: { title: page.title }
    });
    if (!result.success || !result.outputPath) {
      throw new Error(result.error || '网页转换失败');
    }
    return { outputPath: result.outputPath, title: page.title, bytes: page.bytes };
  } finally {
    try { fs.unlinkSync(tempHtml); } catch { /* 忽略清理失败 */ }
  }
});

/* ========== v2.0 阶段 3：可选 AI 辅助排版（默认关闭，Diff 确认后才写回） ========== */

ipcMain.handle('ai-set-api-key', async (_event, plainKey: string): Promise<{ saved: boolean; message: string }> => {
  if (typeof plainKey !== 'string') return { saved: false, message: '无效的密钥' };
  const key = plainKey.trim();
  if (!key) {
    saveSettings(app.getPath('userData'), { aiConfig: { ...loadSettings(app.getPath('userData')).aiConfig, apiKeyEncrypted: undefined } });
    return { saved: true, message: t('aiApiKeyClear') };
  }
  if (!safeStorage.isEncryptionAvailable()) {
    return { saved: false, message: '当前系统不支持安全加密存储 API 密钥' };
  }
  const encrypted = safeStorage.encryptString(key).toString('base64');
  const current = loadSettings(app.getPath('userData')).aiConfig;
  saveSettings(app.getPath('userData'), { aiConfig: { ...current, apiKeyEncrypted: encrypted } });
  return { saved: true, message: t('aiApiKeySaved') };
});

ipcMain.handle('ai-get-status', async (): Promise<{ hasKey: boolean; encryptionAvailable: boolean }> => ({
  hasKey: !!loadSettings(app.getPath('userData')).aiConfig.apiKeyEncrypted,
  encryptionAvailable: safeStorage.isEncryptionAvailable()
}));

ipcMain.handle('ai-test-connection', async (): Promise<{ ok: boolean; message: string }> => {
  const config = loadSettings(app.getPath('userData')).aiConfig;
  return testAiConnection({ config, apiKey: decryptApiKey() });
});

/** 返回修改前后文本供 AiDiffModal 对比；绝不写文件 */
ipcMain.handle('ai-run-task', async (_event, outputPath: string, task: AiTask): Promise<{
  before: string;
  after: string;
  outputPath: string;
} | null> => {
  const config = loadSettings(app.getPath('userData')).aiConfig;
  if (!isAiEnabled(config) || !config.tasks.includes(task)) return null;
  const ext = path.extname(outputPath).toLowerCase();
  if (!AI_TEXT_EXTENSIONS.includes(ext)) return null;
  let before: string;
  try {
    const stat = fs.statSync(outputPath);
    if (!stat.isFile() || stat.size > AI_MAX_INPUT_BYTES) return null;
    before = fs.readFileSync(outputPath, 'utf-8');
  } catch {
    return null;
  }
  if (!before.trim()) return null;
  const after = await requestAiCompletion({ config, apiKey: decryptApiKey(), task, content: before });
  return { before, after, outputPath };
});

/** 仅在用户点击 AiDiffModal「应用修改」后调用，写回目标文件 */
ipcMain.handle('ai-apply-result', async (_event, outputPath: string, content: string): Promise<{ success: boolean; error?: string }> => {
  try {
    const ext = path.extname(outputPath).toLowerCase();
    if (!AI_TEXT_EXTENSIONS.includes(ext)) return { success: false, error: '不支持写入该类型的文件' };
    fs.writeFileSync(outputPath, content, 'utf-8');
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : '写入失败' };
  }
});

/* ========== v2.0 阶段 3：热文件夹自动转换 ========== */

ipcMain.handle('watch-get-rules', async (): Promise<WatchFolderRule[]> => {
  return loadSettings(app.getPath('userData')).watchFolders;
});

ipcMain.handle('watch-apply-rules', async (_event, rules: WatchFolderRule[]): Promise<{
  rules: WatchFolderRule[];
  errors: string[];
}> => {
  const synced = syncWatchers(Array.isArray(rules) ? rules : []);
  saveSettings(app.getPath('userData'), { watchFolders: synced.applied });
  return { rules: synced.applied, errors: synced.errors };
});

ipcMain.handle('watch-stop-all', async (): Promise<WatchFolderRule[]> => {
  watchManager.stopAll();
  const rules = loadSettings(app.getPath('userData')).watchFolders.map(rule => ({ ...rule, enabled: false }));
  saveSettings(app.getPath('userData'), { watchFolders: rules });
  return rules;
});

/* ========== v1.2 前置补齐 / v2.1 阶段 3：PDF 工具箱 ========== */

ipcMain.handle('pdf-merge', async (_event, inputPaths: string[], outputPath: string): Promise<string> => {
  return mergePdfs(inputPaths, outputPath);
});

ipcMain.handle('pdf-split', async (
  _event, inputPath: string, rangeInput: string, outputDir: string, mode: PdfSplitMode
): Promise<string[]> => {
  return splitPdf(inputPath, rangeInput, outputDir, mode);
});

ipcMain.handle('pdf-watermark', async (
  _event, inputPath: string, outputPath: string, options: PdfWatermarkOptions
): Promise<string> => {
  return addWatermark(inputPath, outputPath, options, renderWatermarkPng);
});

ipcMain.handle('pdf-get-metadata', async (_event, inputPath: string): Promise<PdfMetadata> =>
  getPdfMetadata(inputPath));

ipcMain.handle('pdf-update-metadata', async (
  _event, inputPath: string, outputPath: string, metadata: PdfMetadata
): Promise<string> => updatePdfMetadata(inputPath, outputPath, metadata));

ipcMain.handle('pdf-strip-metadata', async (
  _event, inputPath: string, outputPath: string
): Promise<string> => stripPdfMetadata(inputPath, outputPath));

ipcMain.handle('pdf-split-outline', async (
  _event, inputPath: string, outputDir: string
): Promise<string[]> => splitPdfByOutline(inputPath, outputDir));

ipcMain.handle('pdf-to-images', async (
  _event, options: PdfToImageOptions
): Promise<PdfToImageResult> => exportPdfToImages(options));

ipcMain.handle('pdf-organize', async (
  _event, inputPath: string, outputPath: string, pages: PageSpec[]
): Promise<string> => organizePdf(inputPath, outputPath, pages));

ipcMain.handle('pdf-encrypt', async (
  _event, inputPath: string, outputPath: string, userPassword: string, options?: EncryptPdfOptions
): Promise<string> => encryptPdf(inputPath, outputPath, userPassword, options));

/** 解密失败时返回结构化错误码，严禁记录或返回密码本身 */
ipcMain.handle('pdf-decrypt', async (
  _event, inputPath: string, outputPath: string, password: string
): Promise<{ success: boolean; outputPath?: string; code?: string; error?: string }> => {
  try {
    return { success: true, outputPath: await decryptPdf(inputPath, outputPath, password) };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code: unknown }).code)
      : undefined;
    return {
      success: false,
      code: code === 'PASSWORD_INCORRECT' || code === 'PASSWORD_REQUIRED' ? code : undefined,
      error: code ? (error instanceof Error ? error.message : '密码错误') : '文件打不开，可能不是有效的 PDF'
    };
  }
});

ipcMain.handle('pdf-thumbnails', async (
  _event, filePath: string, pageIndices: number[], scale?: number
) => renderPdfThumbnails(filePath, pageIndices, scale));

ipcMain.handle('postprocess-merge-pdfs', async (_event, outputPaths: string[]): Promise<string> =>
  mergeOutputsToSinglePdf(outputPaths));

ipcMain.handle('postprocess-zip', async (_event, outputPaths: string[], zipPath: string): Promise<string> =>
  packOutputsToZip(outputPaths, zipPath));

/** 工具箱串联流水线：合并 → 水印 → 加密，自动清理临时文件 */
ipcMain.handle('pdf-pipeline', async (_event, options: PdfPipelineOptions) =>
  runPdfPipeline(options));

/* ========== v2.3 阶段 1：图片转 PDF 与 PDF 压缩瘦身 ========== */

ipcMain.handle('images-to-pdf', async (_event, options: ImagesToPdfOptions): Promise<string> =>
  imagesToPdf(options));

ipcMain.handle('pdf-compress', async (
  _event, inputPath: string, outputPath: string, preset: CompressionPreset
): Promise<PdfCompressResult> => compressPdf({ inputPath, outputPath, preset }));

/* ========== v2.3 阶段 3：PDF 进阶小工具 ========== */

ipcMain.handle('pdf-detect-blank', async (_event, inputPath: string): Promise<number[]> =>
  detectBlankPages(inputPath));

ipcMain.handle('pdf-add-page-numbers', async (
  _event, inputPath: string, outputPath: string, pageOptions?: Parameters<typeof addPageNumbersToPdf>[2]
): Promise<string> => addPageNumbersToPdf(inputPath, outputPath, pageOptions));

ipcMain.handle('pdf-nup', async (
  _event, inputPath: string, outputPath: string, perSheet: 2 | 4
): Promise<string> => nUpPdf(inputPath, outputPath, perSheet));

/* ========== v2.2 阶段 4：诊断日志与配置备份 ========== */

ipcMain.handle('export-diagnostics', async () => {
  const userDataDir = app.getPath('userData');
  const opts: SaveDialogOptions = {
    title: t('dialogExportDiagnostics'),
    defaultPath: `diagnostics-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.zip`,
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  };
  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, opts)
    : await dialog.showSaveDialog(opts);
  if (result.canceled || !result.filePath) return undefined;
  return exportDiagnosticPackage({
    userDataDir,
    version: app.getVersion(),
    workerStatus: { concurrency: jobQueue.concurrency, jobs: jobQueue.listJobs().length }
  }, result.filePath);
});

ipcMain.handle('export-backup', async () => {
  const userDataDir = app.getPath('userData');
  const opts: SaveDialogOptions = {
    title: t('dialogExportBackup'),
    defaultPath: `fcd-backup-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.zip`,
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  };
  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, opts)
    : await dialog.showSaveDialog(opts);
  if (result.canceled || !result.filePath) return undefined;
  return exportBackup(userDataDir, result.filePath);
});

ipcMain.handle('import-backup', async () => {
  const userDataDir = app.getPath('userData');
  const opts: OpenDialogOptions = {
    title: t('dialogImportBackup'),
    properties: ['openFile'],
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, opts)
    : await dialog.showOpenDialog(opts);
  if (result.canceled || !result.filePaths[0]) return undefined;
  const res = await importBackup(userDataDir, fs.readFileSync(result.filePaths[0]));
  if (res.ok) {
    currentLocale = loadSettings(userDataDir).locale;
    applyThemeMode(loadSettings(userDataDir).themeMode);
    jobQueue.setConcurrency(loadSettings(userDataDir).concurrency);
    refreshTrayMenu();
  }
  return res;
});
