import { contextBridge, ipcRenderer } from 'electron';
import { AiTask, AppSettings, ConversionOptions, ConversionPreset, ConversionProgress, FileFormat, FileInfo, FolderScanResult, HistoryEntry, Locale, PreviewContent, SystemPaths, WatchFolderRule } from '../types';

export interface PresetImportResult {
  imported: ConversionPreset[];
  invalid: number;
  presets: ConversionPreset[];
}

contextBridge.exposeInMainWorld('electronAPI', {
  selectFiles: (): Promise<string[]> => ipcRenderer.invoke('select-files'),
  selectFolder: (): Promise<string> => ipcRenderer.invoke('select-folder'),
  scanFolder: (folderPath: string): Promise<FolderScanResult> => ipcRenderer.invoke('scan-folder', folderPath),
  selectOutputDir: (): Promise<string> => ipcRenderer.invoke('select-output-dir'),
  getDefaultOutputDir: (): Promise<string> => ipcRenderer.invoke('get-default-output-dir'),
  getSystemPaths: (): Promise<SystemPaths> => ipcRenderer.invoke('get-system-paths'),
  getCapabilities: (): Promise<{
    capabilityTable: Partial<Record<FileFormat, FileFormat[]>>;
    inputFormats: FileFormat[];
    outputFormats: FileFormat[];
  }> => ipcRenderer.invoke('get-capabilities'),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('get-settings'),
  updateSettings: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke('update-settings', patch),
  getLocale: (): Promise<Locale> => ipcRenderer.invoke('get-locale'),

  getPresets: (): Promise<ConversionPreset[]> => ipcRenderer.invoke('get-presets'),
  savePreset: (data: unknown): Promise<ConversionPreset[]> => ipcRenderer.invoke('save-preset', data),
  renamePreset: (id: string, name: string): Promise<ConversionPreset[]> => ipcRenderer.invoke('rename-preset', id, name),
  deletePreset: (id: string): Promise<ConversionPreset[]> => ipcRenderer.invoke('delete-preset', id),
  exportPresets: (): Promise<string | undefined> => ipcRenderer.invoke('export-presets'),
  importPresets: (): Promise<PresetImportResult | undefined> => ipcRenderer.invoke('import-presets'),

  convertFile: (inputPath: string, options: ConversionOptions) =>
    ipcRenderer.invoke('convert-file', inputPath, options),

  getFileInfo: (filePath: string): Promise<FileInfo> =>
    ipcRenderer.invoke('get-file-info', filePath),

  openFile: (filePath: string) => ipcRenderer.invoke('open-file', filePath),
  openFolder: (folderPath: string) => ipcRenderer.invoke('open-folder', folderPath),
  showItemInFolder: (filePath: string) => ipcRenderer.invoke('show-item-in-folder', filePath),

  readPreviewContent: (filePath: string): Promise<PreviewContent> => ipcRenderer.invoke('read-preview-content', filePath),

  aiSetApiKey: (plainKey: string): Promise<{ saved: boolean; message: string }> =>
    ipcRenderer.invoke('ai-set-api-key', plainKey),
  aiGetStatus: (): Promise<{ hasKey: boolean; encryptionAvailable: boolean }> =>
    ipcRenderer.invoke('ai-get-status'),
  aiTestConnection: (): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('ai-test-connection'),
  aiRunTask: (outputPath: string, task: AiTask): Promise<{ before: string; after: string; outputPath: string } | null> =>
    ipcRenderer.invoke('ai-run-task', outputPath, task),
  aiApplyResult: (outputPath: string, content: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-apply-result', outputPath, content),

  watchGetRules: (): Promise<WatchFolderRule[]> => ipcRenderer.invoke('watch-get-rules'),
  watchApplyRules: (rules: WatchFolderRule[]): Promise<{ rules: WatchFolderRule[]; errors: string[] }> =>
    ipcRenderer.invoke('watch-apply-rules', rules),
  watchStopAll: (): Promise<WatchFolderRule[]> => ipcRenderer.invoke('watch-stop-all'),
  getHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke('get-history'),
  addHistory: (entry: HistoryEntry): Promise<HistoryEntry[]> => ipcRenderer.invoke('add-history', entry),
  removeHistory: (id: string): Promise<HistoryEntry[]> => ipcRenderer.invoke('remove-history', id),
  clearHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke('clear-history'),

  onConversionProgress: (callback: (progress: ConversionProgress) => void) => {
    ipcRenderer.on('conversion-progress', (_, progress) => callback(progress));
  },

  removeConversionProgressListener: () => {
    ipcRenderer.removeAllListeners('conversion-progress');
  },

  onHistoryUpdated: (callback: () => void) => {
    ipcRenderer.on('history-updated', () => callback());
  },

  removeHistoryUpdatedListener: () => {
    ipcRenderer.removeAllListeners('history-updated');
  }
});
