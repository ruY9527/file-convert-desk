import { app, BrowserWindow, ipcMain, dialog, shell, OpenDialogOptions } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { FileConverter, detectFormat } from '../converter';
import { AppSettings, ConversionOptions, FolderScanResult, HistoryEntry, PreviewContent, SystemPaths, createFileInfo } from '../types';
import { renderHtmlToPdf } from './pdf-renderer';
import { loadSettings, saveSettings } from './settings-store';
import { scanFolder } from './folder-scanner';
import { addHistory, clearHistory, loadHistory, removeHistory } from './history-store';
import { readPreviewContent } from './preview-service';

let mainWindow: BrowserWindow | null = null;
const converter = new FileConverter(renderHtmlToPdf);

function createWindow() {
  const userDataDir = app.getPath('userData');
  const bounds = loadSettings(userDataDir).windowBounds;
  mainWindow = new BrowserWindow({
    width: bounds?.width ?? 900,
    height: bounds?.height ?? 700,
    x: bounds?.x,
    y: bounds?.y,
    minWidth: 800,
    minHeight: 600,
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

app.whenReady().then(() => {
  // 启动时自动清理 30 天前的历史记录
  loadHistory(app.getPath('userData'));
  createWindow();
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
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '支持的文件', extensions: ['pdf', 'docx', 'md', 'markdown', 'html', 'htm', 'txt'] }
    ]
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);

  return result.filePaths;
});

ipcMain.handle('select-folder', async () => {
  const options: OpenDialogOptions = { properties: ['openDirectory'] };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);

  return result.filePaths[0];
});

ipcMain.handle('scan-folder', async (_event, folderPath: string): Promise<FolderScanResult> => {
  return scanFolder(folderPath);
});

ipcMain.handle('select-output-dir', async () => {
  const options: OpenDialogOptions = { properties: ['openDirectory', 'createDirectory'] };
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

ipcMain.handle('get-settings', async (): Promise<AppSettings> => {
  return loadSettings(app.getPath('userData'));
});

ipcMain.handle('update-settings', async (_event, patch: Partial<AppSettings>): Promise<AppSettings> => {
  return saveSettings(app.getPath('userData'), patch);
});

ipcMain.handle('convert-file', async (event, inputPath: string, options: ConversionOptions) => {
  return await converter.convert(inputPath, options, (progress) => {
    mainWindow?.webContents.send('conversion-progress', progress);
  });
});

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

ipcMain.handle('get-history', async (): Promise<HistoryEntry[]> => {
  return loadHistory(app.getPath('userData'));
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
