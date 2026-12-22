import { AiTask, AppSettings, ConversionPreset, ConversionResult, FileFormat, FileInfo, FolderScanResult, HistoryEntry, Locale, PdfMetadata, PdfSplitMode, PdfWatermarkOptions, PreviewContent, ConversionOptions, ConversionProgress, SystemPaths, WatchFolderRule } from '../types';

interface ElectronAPI {
  selectFiles(): Promise<string[]>;
  selectFolder(): Promise<string>;
  scanFolder(folderPath: string): Promise<FolderScanResult>;
  selectOutputDir(): Promise<string>;
  getDefaultOutputDir(): Promise<string>;
  getSystemPaths(): Promise<SystemPaths>;
  getCapabilities(): Promise<{
    capabilityTable: Partial<Record<FileFormat, FileFormat[]>>;
    inputFormats: FileFormat[];
    outputFormats: FileFormat[];
  }>;
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  getLocale(): Promise<Locale>;
  getTheme(): Promise<{ mode: AppSettings['themeMode']; resolved: 'light' | 'dark' }>;
  getPresets(): Promise<ConversionPreset[]>;
  savePreset(data: unknown): Promise<ConversionPreset[]>;
  renamePreset(id: string, name: string): Promise<ConversionPreset[]>;
  deletePreset(id: string): Promise<ConversionPreset[]>;
  exportPresets(): Promise<string | undefined>;
  importPresets(): Promise<{ imported: ConversionPreset[]; invalid: number; presets: ConversionPreset[] } | undefined>;
  convertFile(inputPath: string, options: ConversionOptions): Promise<ConversionResult>;
  jobCancel(jobId: string): Promise<boolean>;
  jobStatus(jobId: string): Promise<unknown>;
  jobList(): Promise<unknown[]>;
  getFileInfo(filePath: string): Promise<FileInfo>;
  openFile(filePath: string): Promise<void>;
  openFolder(folderPath: string): Promise<void>;
  showItemInFolder(filePath: string): Promise<void>;
  readPreviewContent(filePath: string): Promise<PreviewContent>;
  aiSetApiKey(plainKey: string): Promise<{ saved: boolean; message: string }>;
  aiGetStatus(): Promise<{ hasKey: boolean; encryptionAvailable: boolean }>;
  aiTestConnection(): Promise<{ ok: boolean; message: string }>;
  aiRunTask(outputPath: string, task: AiTask): Promise<{ before: string; after: string; outputPath: string } | null>;
  aiApplyResult(outputPath: string, content: string): Promise<{ success: boolean; error?: string }>;
  watchGetRules(): Promise<WatchFolderRule[]>;
  watchApplyRules(rules: WatchFolderRule[]): Promise<{ rules: WatchFolderRule[]; errors: string[] }>;
  watchStopAll(): Promise<WatchFolderRule[]>;
  pdfMerge(inputPaths: string[], outputPath: string): Promise<string>;
  pdfSplit(inputPath: string, rangeInput: string, outputDir: string, mode: PdfSplitMode): Promise<string[]>;
  pdfWatermark(inputPath: string, outputPath: string, options: PdfWatermarkOptions): Promise<string>;
  pdfGetMetadata(inputPath: string): Promise<PdfMetadata>;
  pdfUpdateMetadata(inputPath: string, outputPath: string, metadata: PdfMetadata): Promise<string>;
  pdfStripMetadata(inputPath: string, outputPath: string): Promise<string>;
  pdfSplitOutline(inputPath: string, outputDir: string): Promise<string[]>;
  getHistory(): Promise<HistoryEntry[]>;
  addHistory(entry: HistoryEntry): Promise<HistoryEntry[]>;
  removeHistory(id: string): Promise<HistoryEntry[]>;
  clearHistory(): Promise<HistoryEntry[]>;
  onConversionProgress(callback: (progress: ConversionProgress) => void): void;
  removeConversionProgressListener(): void;
  onHistoryUpdated(callback: () => void): void;
  removeHistoryUpdatedListener(): void;
  onThemeChanged(callback: (theme: { mode: AppSettings['themeMode']; resolved: 'light' | 'dark' }) => void): void;
  removeThemeChangedListener(): void;
  onMiniShortcutStatus(callback: (status: { ok: boolean; message: string }) => void): void;
  onContextMenuStatus(callback: (status: { ok: boolean; message: string }) => void): void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
