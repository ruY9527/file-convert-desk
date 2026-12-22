import { app, BrowserWindow, ipcMain, dialog, shell, OpenDialogOptions } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { FileConverter, detectFormat } from '../converter';
import { ConversionOptions, createFileInfo } from '../types';
import { renderHtmlToPdf } from './pdf-renderer';

let mainWindow: BrowserWindow | null = null;
const converter = new FileConverter(renderHtmlToPdf);

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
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

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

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
