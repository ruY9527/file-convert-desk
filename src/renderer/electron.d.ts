import { AppSettings, ConversionResult, FileInfo, FolderScanResult, HistoryEntry, PreviewContent, ConversionOptions, ConversionProgress, SystemPaths } from '../types';

interface ElectronAPI {
  selectFiles(): Promise<string[]>;
  selectFolder(): Promise<string>;
  scanFolder(folderPath: string): Promise<FolderScanResult>;
  selectOutputDir(): Promise<string>;
  getDefaultOutputDir(): Promise<string>;
  getSystemPaths(): Promise<SystemPaths>;
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  convertFile(inputPath: string, options: ConversionOptions): Promise<ConversionResult>;
  getFileInfo(filePath: string): Promise<FileInfo>;
  openFile(filePath: string): Promise<void>;
  openFolder(folderPath: string): Promise<void>;
  showItemInFolder(filePath: string): Promise<void>;
  readPreviewContent(filePath: string): Promise<PreviewContent>;
  getHistory(): Promise<HistoryEntry[]>;
  addHistory(entry: HistoryEntry): Promise<HistoryEntry[]>;
  removeHistory(id: string): Promise<HistoryEntry[]>;
  clearHistory(): Promise<HistoryEntry[]>;
  onConversionProgress(callback: (progress: ConversionProgress) => void): void;
  removeConversionProgressListener(): void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
