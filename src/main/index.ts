import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { FileConverter } from '../converter';
import { FileFormat, ConversionOptions } from '../types';

let mainWindow: BrowserWindow | null = null;
const converter = new FileConverter();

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
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '支持的文件', extensions: ['pdf', 'doc', 'docx', 'md', 'html', 'htm', 'txt'] }
    ]
  });

  return result.filePaths;
});

ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openDirectory']
  });

  return result.filePaths[0];
});

ipcMain.handle('select-output-dir', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openDirectory', 'createDirectory']
  });

  return result.filePaths[0];
});

ipcMain.handle('convert-file', async (event, inputPath: string, options: ConversionOptions) => {
  return await converter.convert(inputPath, options, (progress) => {
    mainWindow?.webContents.send('conversion-progress', progress);
  });
});

ipcMain.handle('get-file-info', async (event, filePath: string) => {
  try {
    const stats = fs.statSync(filePath);
    const ext = path.extname(filePath).toLowerCase();

    const formatMap: Record<string, FileFormat> = {
      '.pdf': 'pdf',
      '.doc': 'docx',
      '.docx': 'docx',
      '.md': 'md',
      '.markdown': 'md',
      '.html': 'html',
      '.htm': 'html',
      '.txt': 'txt'
    };

    return {
      path: filePath,
      name: path.basename(filePath),
      format: formatMap[ext] || 'txt',
      size: stats.size
    };
  } catch (error) {
    throw new Error('无法读取文件信息');
  }
});

ipcMain.handle('open-file', async (event, filePath: string) => {
  const { shell } = require('electron');
  await shell.openPath(filePath);
});

ipcMain.handle('open-folder', async (event, folderPath: string) => {
  const { shell } = require('electron');
  await shell.openPath(folderPath);
});

ipcMain.handle('show-item-in-folder', async (event, filePath: string) => {
  const { shell } = require('electron');
  shell.showItemInFolder(filePath);
});
