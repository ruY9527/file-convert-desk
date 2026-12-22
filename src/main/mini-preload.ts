import { contextBridge, ipcRenderer } from 'electron';

/** 迷你悬浮窗专用桥接：仅暴露拖放/选择、提交、进度与打开结果所需能力 */
contextBridge.exposeInMainWorld('miniAPI', {
  selectFiles: (): Promise<string[]> => ipcRenderer.invoke('select-files'),
  submit: (inputPath: string, targetFormat: string): Promise<{ success: boolean; outputPath?: string; error?: string }> =>
    ipcRenderer.invoke('mini-submit', inputPath, targetFormat),
  openFile: (outputPath: string): Promise<void> => ipcRenderer.invoke('open-file', outputPath),
  onProgress: (callback: (progress: { progress: number; message?: string }) => void) => {
    ipcRenderer.on('mini-progress', (_, progress) => callback(progress));
  }
});
