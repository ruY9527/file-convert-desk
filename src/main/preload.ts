import { contextBridge, ipcRenderer } from 'electron';
import { AppSettings, ConversionOptions, ConversionProgress, FileInfo, FolderScanResult, HistoryEntry, PreviewContent, SystemPaths } from '../types';

contextBridge.exposeInMainWorld('electronAPI', {
  selectFiles: (): Promise<string[]> => ipcRenderer.invoke('select-files'),
  selectFolder: (): Promise<string> => ipcRenderer.invoke('select-folder'),
  scanFolder: (folderPath: string): Promise<FolderScanResult> => ipcRenderer.invoke('scan-folder', folderPath),
  selectOutputDir: (): Promise<string> => ipcRenderer.invoke('select-output-dir'),
  getDefaultOutputDir: (): Promise<string> => ipcRenderer.invoke('get-default-output-dir'),
  getSystemPaths: (): Promise<SystemPaths> => ipcRenderer.invoke('get-system-paths'),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('get-settings'),
  updateSettings: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke('update-settings', patch),

  convertFile: (inputPath: string, options: ConversionOptions) =>
    ipcRenderer.invoke('convert-file', inputPath, options),

  getFileInfo: (filePath: string): Promise<FileInfo> =>
    ipcRenderer.invoke('get-file-info', filePath),

  openFile: (filePath: string) => ipcRenderer.invoke('open-file', filePath),
  openFolder: (folderPath: string) => ipcRenderer.invoke('open-folder', folderPath),
  showItemInFolder: (filePath: string) => ipcRenderer.invoke('show-item-in-folder', filePath),

  readPreviewContent: (filePath: string): Promise<PreviewContent> => ipcRenderer.invoke('read-preview-content', filePath),
  getHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke('get-history'),
  addHistory: (entry: HistoryEntry): Promise<HistoryEntry[]> => ipcRenderer.invoke('add-history', entry),
  removeHistory: (id: string): Promise<HistoryEntry[]> => ipcRenderer.invoke('remove-history', id),
  clearHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke('clear-history'),

  onConversionProgress: (callback: (progress: ConversionProgress) => void) => {
    ipcRenderer.on('conversion-progress', (_, progress) => callback(progress));
  },

  removeConversionProgressListener: () => {
    ipcRenderer.removeAllListeners('conversion-progress');
  }
});
