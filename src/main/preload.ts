import { contextBridge, ipcRenderer } from 'electron';
import { FileFormat, ConversionOptions, ConversionProgress, FileInfo } from '../types';

contextBridge.exposeInMainWorld('electronAPI', {
  selectFiles: (): Promise<string[]> => ipcRenderer.invoke('select-files'),
  selectFolder: (): Promise<string> => ipcRenderer.invoke('select-folder'),
  selectOutputDir: (): Promise<string> => ipcRenderer.invoke('select-output-dir'),
  getDefaultOutputDir: (): Promise<string> => ipcRenderer.invoke('get-default-output-dir'),

  convertFile: (inputPath: string, options: ConversionOptions) =>
    ipcRenderer.invoke('convert-file', inputPath, options),

  getFileInfo: (filePath: string): Promise<FileInfo> =>
    ipcRenderer.invoke('get-file-info', filePath),

  openFile: (filePath: string) => ipcRenderer.invoke('open-file', filePath),
  openFolder: (folderPath: string) => ipcRenderer.invoke('open-folder', folderPath),
  showItemInFolder: (filePath: string) => ipcRenderer.invoke('show-item-in-folder', filePath),

  onConversionProgress: (callback: (progress: ConversionProgress) => void) => {
    ipcRenderer.on('conversion-progress', (_, progress) => callback(progress));
  },

  removeConversionProgressListener: () => {
    ipcRenderer.removeAllListeners('conversion-progress');
  }
});
