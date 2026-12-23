import { AiTask, AppSettings, CompressionPreset, ConversionPreset, ConversionResult, EncryptPdfOptions, FileFormat, FileInfo, FolderScanResult, HistoryEntry, ImagesToPdfOptions, Locale, PageSpec, PdfCompressResult, PdfMetadata, PdfSplitMode, PdfToImageOptions, PdfToImageResult, PdfWatermarkOptions, PreviewContent, ConversionOptions, ConversionProgress, SystemPaths, WatchFolderRule } from '../types';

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
  pdfToImages(options: PdfToImageOptions): Promise<PdfToImageResult>;
  pdfOrganize(inputPath: string, outputPath: string, pages: PageSpec[]): Promise<string>;
  pdfEncrypt(inputPath: string, outputPath: string, userPassword: string, options?: EncryptPdfOptions): Promise<string>;
  pdfDecrypt(inputPath: string, outputPath: string, password: string): Promise<{ success: boolean; outputPath?: string; code?: string; error?: string }>;
  pdfThumbnails(filePath: string, pageIndices: number[], scale?: number): Promise<{ sourceIndex: number; data: string; width: number; height: number }[]>;
  postprocessMergePdfs(outputPaths: string[]): Promise<string>;
  postprocessZip(outputPaths: string[], zipPath: string): Promise<string>;
  pdfPipeline(options: { inputPaths: string[]; outputPath: string; watermark?: PdfWatermarkOptions; encryptPassword?: string }): Promise<{ outputPath: string; steps: string[] }>;
  imagesToPdf(options: ImagesToPdfOptions): Promise<string>;
  pdfCompress(inputPath: string, outputPath: string, preset: CompressionPreset): Promise<PdfCompressResult>;
  pdfDetectBlank(inputPath: string): Promise<number[]>;
  pdfAddPageNumbers(inputPath: string, outputPath: string, pageOptions?: Record<string, unknown>): Promise<string>;
  pdfNUp(inputPath: string, outputPath: string, perSheet: 2 | 4): Promise<string>;
  exportDiagnostics(): Promise<string | undefined>;
  exportBackup(): Promise<string | undefined>;
  importBackup(): Promise<{ ok: boolean; error?: string; backedUpFiles: string[] } | undefined>;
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
