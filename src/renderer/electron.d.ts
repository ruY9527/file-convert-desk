import { AiTask, AppSettings, CompressionPreset, ConversionPreset, ConversionResult, EncryptPdfOptions, FileFormat, FileInfo, FolderScanResult, HistoryEntry, ImagesToPdfOptions, Locale, PageSpec, PdfCompressResult, PdfMetadata, PdfSplitMode, PdfToImageOptions, PdfToImageResult, PdfWatermarkOptions, PreviewContent, ConversionOptions, ConversionProgress, SystemPaths, WatchFolderRule } from '../types';
import { RedactMatch, RedactRuleConfig } from '../converter/redact-service';
import { PdfAnnotation } from '../converter/pdf-annotate';
import { SignatureItem } from '../main/signature-store';
import { LocalStats } from '../main/local-stats';

interface ElectronAPI {
  selectFiles(): Promise<string[]>;
  selectFolder(): Promise<string>;
  scanFolder(folderPath: string): Promise<FolderScanResult>;
  selectOutputDir(): Promise<string>;
  selectScriptPath(): Promise<string | undefined>;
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
  getAppVersion(): Promise<string>;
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
  selectSavePath(defaultName: string, extensions?: string[]): Promise<string | undefined>;
  redactScan(filePath: string, rules: RedactRuleConfig): Promise<{ text: string; matches: RedactMatch[]; truncated: boolean }>;
  redactApply(filePath: string, matches: RedactMatch[], outputPath?: string): Promise<string>;
  editRead(filePath: string): Promise<{ content: string; truncated: boolean }>;
  editSave(filePath: string, content: string): Promise<void>;
  editExport(sourcePath: string, content: string, targetFormat: 'pdf' | 'docx' | 'html', outputPath: string): Promise<ConversionResult>;
  docStatsAnalyze(filePaths: string[]): Promise<import('../converter/doc-stats').DocStatsSummary>;
  docStatsExport(filePaths: string[], format: 'csv' | 'md', outputPath: string): Promise<string>;
  docSplit(filePath: string, outputDir: string, mode: import('../converter/doc-split-merge').DocSplitMode): Promise<string[]>;
  docMerge(filePaths: string[], outputPath: string, options: import('../converter/doc-split-merge').MergeOptions): Promise<string>;
  docExtractText(filePath: string): Promise<import('../converter/doc-text').ExtractedDocText>;
  docDiff(leftPath: string, rightPath: string, options: import('../converter/doc-diff').DiffOptions): Promise<import('../converter/doc-diff').DocDiffResult>;
  docDiffExport(result: import('../converter/doc-diff').DocDiffResult, leftName: string, rightName: string, format: 'html' | 'pdf', outputPath: string): Promise<string>;
  ocrLanguagesList(): Promise<{ code: string; size: number }[]>;
  ocrLanguageImport(): Promise<string | undefined>;
  ocrLanguageDelete(code: string): Promise<void>;
  ocrRun(imagePath: string, options?: import('../converter/ocr-service').OcrRunOptions): Promise<{ result: import('../converter/ocr-service').OcrResult; outputPath: string }>;
  pdfAnnotate(inputPath: string, outputPath: string, annotations: PdfAnnotation[]): Promise<string>;
  pdfPageCount(inputPath: string): Promise<number>;
  signatureList(): Promise<SignatureItem[]>;
  signatureSave(name: string, pngDataUrl: string): Promise<SignatureItem>;
  signatureImport(sourcePath: string, name?: string): Promise<SignatureItem>;
  signatureRename(id: string, name: string): Promise<SignatureItem[]>;
  signatureDelete(id: string): Promise<SignatureItem[]>;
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
  getLocalStats(): Promise<LocalStats>;
  addHistory(entry: HistoryEntry): Promise<HistoryEntry[]>;
  removeHistory(id: string): Promise<HistoryEntry[]>;
  clearHistory(): Promise<HistoryEntry[]>;
  updateHistoryMeta(id: string, patch: { starred?: boolean; tags?: string[]; note?: string }): Promise<HistoryEntry[]>;
  exportHistory(format: 'csv' | 'json'): Promise<string | undefined>;
  selectZip(): Promise<string | undefined>;
  inspectZip(zipPath: string): Promise<import('../main/archive-service').ZipInspection>;
  zipCleanup(tempDir: string): Promise<void>;
  emlInspect(filePath: string): Promise<{
    subject: string; from: string; to: string; cc: string; date: string;
    attachments: { filename: string; contentType: string; size: number }[];
  }>;
  emlExportAttachments(filePath: string): Promise<string[]>;
  urlFetchConvert(rawUrl: string, targetFormat: FileFormat): Promise<{
    outputPath: string; title: string; bytes: number;
  }>;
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
  /** Vite 构建时从 package.json 注入的真实版本号 */
  const __APP_VERSION__: string;
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
