import { contextBridge, ipcRenderer } from 'electron';
import { AiTask, AppSettings, CompressionPreset, ConversionOptions, ConversionPreset, ConversionProgress, ConversionResult, EncryptPdfOptions, FileFormat, FileInfo, FolderScanResult, HistoryEntry, ImagesToPdfOptions, Locale, PageSpec, PdfCompressResult, PdfMetadata, PdfSplitMode, PdfToImageOptions, PdfToImageResult, PdfWatermarkOptions, PreviewContent, SystemPaths, WatchFolderRule } from '../types';
import { RedactMatch, RedactRuleConfig } from '../converter/redact-service';
import { PdfAnnotation } from '../converter/pdf-annotate';
import { SignatureItem } from './signature-store';
import { LocalStats } from './local-stats';
import type { JobQueueSnapshot } from './job-queue';
import type { DuplicateCheckItem, DuplicateCheckResult } from './duplicate-check';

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
  selectScriptPath: (): Promise<string | undefined> => ipcRenderer.invoke('select-script'),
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
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('get-app-version'),
  clipboardPaste: (): Promise<import('../main/clipboard-service').ClipboardPasteResult | null> =>
    ipcRenderer.invoke('clipboard-paste'),
  getOnboardingState: (): Promise<{ shouldShow: boolean }> => ipcRenderer.invoke('get-onboarding-state'),
  getTheme: (): Promise<{ mode: AppSettings['themeMode']; resolved: 'light' | 'dark' }> =>
    ipcRenderer.invoke('get-theme'),

  getPresets: (): Promise<ConversionPreset[]> => ipcRenderer.invoke('get-presets'),
  savePreset: (data: unknown): Promise<ConversionPreset[]> => ipcRenderer.invoke('save-preset', data),
  renamePreset: (id: string, name: string): Promise<ConversionPreset[]> => ipcRenderer.invoke('rename-preset', id, name),
  deletePreset: (id: string): Promise<ConversionPreset[]> => ipcRenderer.invoke('delete-preset', id),
  exportPresets: (): Promise<string | undefined> => ipcRenderer.invoke('export-presets'),
  importPresets: (): Promise<PresetImportResult | undefined> => ipcRenderer.invoke('import-presets'),

  convertFile: (inputPath: string, options: ConversionOptions) =>
    ipcRenderer.invoke('convert-file', inputPath, options),
  jobCancel: (jobId: string): Promise<boolean> => ipcRenderer.invoke('job-cancel', jobId),
  jobStatus: (jobId: string): Promise<unknown> => ipcRenderer.invoke('job-status', jobId),
  jobList: (): Promise<unknown[]> => ipcRenderer.invoke('job-list'),

  // v3.2：全局任务队列与防重复转换
  jobsList: (): Promise<JobQueueSnapshot> => ipcRenderer.invoke('jobs-list'),
  jobsCheckDuplicates: (items: DuplicateCheckItem[]): Promise<DuplicateCheckResult[]> =>
    ipcRenderer.invoke('jobs-check-duplicates', items),
  jobsCancel: (jobId: string): Promise<boolean> => ipcRenderer.invoke('jobs-cancel', jobId),
  jobsMoveFront: (jobId: string): Promise<boolean> => ipcRenderer.invoke('jobs-move-front', jobId),
  jobsRetry: (jobId: string): Promise<boolean> => ipcRenderer.invoke('jobs-retry', jobId),
  jobsPause: (): Promise<void> => ipcRenderer.invoke('jobs-pause'),
  jobsResume: (): Promise<void> => ipcRenderer.invoke('jobs-resume'),
  jobsCancelPending: (): Promise<number> => ipcRenderer.invoke('jobs-cancel-pending'),
  jobsClearFinished: (): Promise<number> => ipcRenderer.invoke('jobs-clear-finished'),

  getFileInfo: (filePath: string): Promise<FileInfo> =>
    ipcRenderer.invoke('get-file-info', filePath),

  openFile: (filePath: string) => ipcRenderer.invoke('open-file', filePath),
  openFolder: (folderPath: string) => ipcRenderer.invoke('open-folder', folderPath),
  showItemInFolder: (filePath: string) => ipcRenderer.invoke('show-item-in-folder', filePath),

  readPreviewContent: (filePath: string): Promise<PreviewContent> => ipcRenderer.invoke('read-preview-content', filePath),
  selectSavePath: (defaultName: string, extensions?: string[]): Promise<string | undefined> =>
    ipcRenderer.invoke('select-save-path', defaultName, extensions),
  redactScan: (filePath: string, rules: RedactRuleConfig): Promise<{ text: string; matches: RedactMatch[]; truncated: boolean }> =>
    ipcRenderer.invoke('redact-scan', filePath, rules),
  redactApply: (filePath: string, matches: RedactMatch[], outputPath?: string): Promise<string> =>
    ipcRenderer.invoke('redact-apply', filePath, matches, outputPath),

  editRead: (filePath: string): Promise<{ content: string; truncated: boolean }> =>
    ipcRenderer.invoke('edit-read', filePath),
  editSave: (filePath: string, content: string): Promise<void> =>
    ipcRenderer.invoke('edit-save', filePath, content),
  editExport: (
    sourcePath: string, content: string, targetFormat: 'pdf' | 'docx' | 'html', outputPath: string
  ): Promise<ConversionResult> => ipcRenderer.invoke('edit-export', sourcePath, content, targetFormat, outputPath),

  docStatsAnalyze: (filePaths: string[]): Promise<import('../converter/doc-stats').DocStatsSummary> =>
    ipcRenderer.invoke('doc-stats-analyze', filePaths),
  docStatsExport: (filePaths: string[], format: 'csv' | 'md', outputPath: string): Promise<string> =>
    ipcRenderer.invoke('doc-stats-export', filePaths, format, outputPath),
  docSplit: (filePath: string, outputDir: string, mode: import('../converter/doc-split-merge').DocSplitMode): Promise<string[]> =>
    ipcRenderer.invoke('doc-split', filePath, outputDir, mode),
  docMerge: (filePaths: string[], outputPath: string, options: import('../converter/doc-split-merge').MergeOptions): Promise<string> =>
    ipcRenderer.invoke('doc-merge', filePaths, outputPath, options),
  docExtractText: (filePath: string): Promise<import('../converter/doc-text').ExtractedDocText> =>
    ipcRenderer.invoke('doc-extract-text', filePath),
  docDiff: (leftPath: string, rightPath: string, options: import('../converter/doc-diff').DiffOptions): Promise<import('../converter/doc-diff').DocDiffResult> =>
    ipcRenderer.invoke('doc-diff', leftPath, rightPath, options),
  docDiffExport: (result: import('../converter/doc-diff').DocDiffResult, leftName: string, rightName: string, format: 'html' | 'pdf', outputPath: string): Promise<string> =>
    ipcRenderer.invoke('doc-diff-export', result, leftName, rightName, format, outputPath),
  ocrLanguagesList: (): Promise<{ code: string; size: number }[]> =>
    ipcRenderer.invoke('ocr-languages-list'),
  ocrLanguageImport: (): Promise<string | undefined> =>
    ipcRenderer.invoke('ocr-language-import'),
  ocrLanguageDelete: (code: string): Promise<void> =>
    ipcRenderer.invoke('ocr-language-delete', code),
  ocrRun: (imagePath: string, options?: import('../converter/ocr-service').OcrRunOptions): Promise<{ result: import('../converter/ocr-service').OcrResult; outputPath: string }> =>
    ipcRenderer.invoke('ocr-run', imagePath, options),
  ocrPdfRun: (taskId: string, inputPath: string, options?: import('../converter/pdf-ocr').PdfOcrRunRequest): Promise<import('../converter/pdf-ocr').PdfOcrResult> =>
    ipcRenderer.invoke('ocr-pdf-run', taskId, inputPath, options),
  ocrPdfCancel: (taskId: string): Promise<void> =>
    ipcRenderer.invoke('ocr-pdf-cancel', taskId),
  ocrBatchRun: (taskId: string, options: import('../converter/ocr-service').BatchImageOcrRunRequest): Promise<import('../converter/ocr-service').BatchImageOcrResult> =>
    ipcRenderer.invoke('ocr-batch-run', taskId, options),
  onOcrProgress: (callback: (info: {
    taskId: string; page?: number; totalPages?: number; index?: number; total?: number; percent: number;
  }) => void) => {
    const listener = (_event: unknown, info: {
      taskId: string; page?: number; totalPages?: number; index?: number; total?: number; percent: number;
    }) => callback(info);
    ipcRenderer.on('ocr-progress', listener);
    return () => ipcRenderer.removeListener('ocr-progress', listener);
  },

  // v3.5 阶段 2：离线模板批量生成（Mail Merge）
  mailMergeAnalyze: (options: Record<string, unknown>): Promise<{
    report: import('../converter/mail-merge').MailMergeFieldReport;
    totalRows: number;
    columns: string[];
    rows: Record<string, string>[];
  }> => ipcRenderer.invoke('mail-merge-analyze', options),
  mailMergePreview: (options: Record<string, unknown>): Promise<{
    rowIndex: number; totalRows: number; row: Record<string, string>; fileName: string;
    preview: string; report: import('../converter/mail-merge').MailMergeFieldReport;
  }> => ipcRenderer.invoke('mail-merge-preview', options),
  mailMergeRun: (taskId: string, options: Record<string, unknown>): Promise<import('../converter/mail-merge').MailMergeResult> =>
    ipcRenderer.invoke('mail-merge-run', taskId, options),
  mailMergeCancel: (taskId: string): Promise<void> => ipcRenderer.invoke('mail-merge-cancel', taskId),
  onMailMergeProgress: (callback: (info: { taskId: string; current: number; total: number; percent: number }) => void) => {
    const listener = (_event: unknown, info: { taskId: string; current: number; total: number; percent: number }) => callback(info);
    ipcRenderer.on('mail-merge-progress', listener);
    return () => ipcRenderer.removeListener('mail-merge-progress', listener);
  },

  // v3.5 阶段 3：跨格式离线全文检索与安全批量替换
  docSearch: (options: Record<string, unknown>): Promise<import('../converter/doc-search').DocSearchResult> =>
    ipcRenderer.invoke('doc-search', options),
  docSearchExport: (
    result: import('../converter/doc-search').DocSearchResult, format: 'csv' | 'md', outputPath: string
  ): Promise<string> => ipcRenderer.invoke('doc-search-export', result, format, outputPath),
  docReplaceDryRun: (options: Record<string, unknown>): Promise<import('../converter/doc-search').DocReplaceDryRunItem[]> =>
    ipcRenderer.invoke('doc-replace-dry-run', options),
  docReplaceRun: (options: Record<string, unknown>): Promise<import('../converter/doc-search').DocReplaceResult> =>
    ipcRenderer.invoke('doc-replace-run', options),

  pdfAnnotate: (inputPath: string, outputPath: string, annotations: PdfAnnotation[]): Promise<string> =>
    ipcRenderer.invoke('pdf-annotate', inputPath, outputPath, annotations),
  pdfPageCount: (inputPath: string): Promise<number> => ipcRenderer.invoke('pdf-page-count', inputPath),
  signatureList: (): Promise<SignatureItem[]> => ipcRenderer.invoke('signature-list'),
  signatureSave: (name: string, pngDataUrl: string): Promise<SignatureItem> =>
    ipcRenderer.invoke('signature-save', name, pngDataUrl),
  signatureImport: (sourcePath: string, name?: string): Promise<SignatureItem> =>
    ipcRenderer.invoke('signature-import', sourcePath, name),
  signatureRename: (id: string, name: string): Promise<SignatureItem[]> =>
    ipcRenderer.invoke('signature-rename', id, name),
  signatureDelete: (id: string): Promise<SignatureItem[]> => ipcRenderer.invoke('signature-delete', id),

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

  localApiStatus: (): Promise<import('../main/local-api').LocalApiStatus> => ipcRenderer.invoke('local-api-status'),
  localApiSetEnabled: (enabled: boolean, port?: number): Promise<import('../main/local-api').LocalApiStatus> =>
    ipcRenderer.invoke('local-api-set-enabled', enabled, port),
  localApiRegenerateToken: (): Promise<import('../main/local-api').LocalApiStatus> =>
    ipcRenderer.invoke('local-api-regenerate-token'),

  // v3.3 阶段 3：本地 MCP Server 配置与一键复制
  mcpGetClientConfig: (): Promise<string> => ipcRenderer.invoke('mcp-get-client-config'),
  mcpCopyClientConfig: (): Promise<boolean> => ipcRenderer.invoke('mcp-copy-client-config'),

  pluginList: (): Promise<import('../types/plugin').PluginDescriptor[]> => ipcRenderer.invoke('plugin-list'),
  pluginSetEnabled: (id: string, enabled: boolean): Promise<import('../types/plugin').PluginDescriptor[]> =>
    ipcRenderer.invoke('plugin-set-enabled', id, enabled),
  pluginDisableAll: (): Promise<import('../types/plugin').PluginDescriptor[]> => ipcRenderer.invoke('plugin-disable-all'),
  pluginOpenDir: (): Promise<string> => ipcRenderer.invoke('plugin-open-dir'),
  pluginImportZip: (): Promise<import('../types/plugin').PluginDescriptor | undefined> =>
    ipcRenderer.invoke('plugin-import-zip'),
  pluginImportDir: (): Promise<import('../types/plugin').PluginDescriptor | undefined> =>
    ipcRenderer.invoke('plugin-import-dir'),
  pluginConfigSave: (id: string, values: Record<string, unknown>): Promise<import('../types/plugin').PluginDescriptor[]> =>
    ipcRenderer.invoke('plugin-config-save', id, values),
  extractAssets: (options: import('../converter/asset-extractor').ExtractAssetsOptions): Promise<import('../converter/asset-extractor').ExtractAssetsResult> =>
    ipcRenderer.invoke('assets-extract', options),

  projectList: (): Promise<import('../main/project-store').ConversionProject[]> => ipcRenderer.invoke('project-list'),
  projectSave: (data: unknown): Promise<import('../main/project-store').ConversionProject[]> => ipcRenderer.invoke('project-save', data),
  projectDelete: (id: string): Promise<import('../main/project-store').ConversionProject[]> => ipcRenderer.invoke('project-delete', id),
  projectExport: (id: string): Promise<string | undefined> => ipcRenderer.invoke('project-export', id),
  projectImport: (): Promise<import('../main/project-store').ConversionProject[] | undefined> => ipcRenderer.invoke('project-import'),
  projectBuild: (id: string, forceFullRerun?: boolean): Promise<{
    summary: import('../main/project-store').ProjectBuildSummary;
    project: import('../main/project-store').ConversionProject;
  }> => ipcRenderer.invoke('project-build', id, forceFullRerun),

  watchGetRules: (): Promise<WatchFolderRule[]> => ipcRenderer.invoke('watch-get-rules'),
  watchApplyRules: (rules: WatchFolderRule[]): Promise<{ rules: WatchFolderRule[]; errors: string[] }> =>
    ipcRenderer.invoke('watch-apply-rules', rules),
  watchStopAll: (): Promise<WatchFolderRule[]> => ipcRenderer.invoke('watch-stop-all'),

  pdfMerge: (inputPaths: string[], outputPath: string, options?: { autoBookmarks?: boolean }): Promise<string> =>
    ipcRenderer.invoke('pdf-merge', inputPaths, outputPath, options),
  pdfBookmarksRead: (inputPath: string, password?: string): Promise<{ numPages: number; bookmarks: import('../converter/pdf-bookmarks').PdfBookmarkNode[] }> =>
    ipcRenderer.invoke('pdf-bookmarks-read', inputPath, password),
  pdfBookmarksWrite: (options: { inputPath: string; outputPath: string; bookmarks: import('../converter/pdf-bookmarks').PdfBookmarkNode[] }): Promise<string> =>
    ipcRenderer.invoke('pdf-bookmarks-write', options),
  pdfBookmarksExportMd: (options: { bookmarks: import('../converter/pdf-bookmarks').PdfBookmarkNode[]; outputPath: string }): Promise<string> =>
    ipcRenderer.invoke('pdf-bookmarks-export-md', options),
  pdfBookmarksImportMd: (markdownPath: string): Promise<import('../converter/pdf-bookmarks').PdfBookmarkNode[]> =>
    ipcRenderer.invoke('pdf-bookmarks-import-md', markdownPath),
  pdfNormalize: (options: import('../converter/pdf-page-box').PdfNormalizeOptions & { inputPath: string; outputPath: string }): Promise<string> =>
    ipcRenderer.invoke('pdf-normalize', options),
  pdfSplitSpread: (options: import('../converter/pdf-booklet').SplitSpreadOptions): Promise<string> =>
    ipcRenderer.invoke('pdf-split-spread', options),
  pdfBooklet: (options: import('../converter/pdf-booklet').BookletImposeOptions): Promise<string> =>
    ipcRenderer.invoke('pdf-booklet', options),
  pdfSplit: (inputPath: string, rangeInput: string, outputDir: string, mode: PdfSplitMode): Promise<string[]> =>
    ipcRenderer.invoke('pdf-split', inputPath, rangeInput, outputDir, mode),
  pdfWatermark: (inputPath: string, outputPath: string, options: PdfWatermarkOptions): Promise<string> =>
    ipcRenderer.invoke('pdf-watermark', inputPath, outputPath, options),
  pdfGetMetadata: (inputPath: string): Promise<PdfMetadata> =>
    ipcRenderer.invoke('pdf-get-metadata', inputPath),
  pdfUpdateMetadata: (inputPath: string, outputPath: string, metadata: PdfMetadata): Promise<string> =>
    ipcRenderer.invoke('pdf-update-metadata', inputPath, outputPath, metadata),
  pdfStripMetadata: (inputPath: string, outputPath: string): Promise<string> =>
    ipcRenderer.invoke('pdf-strip-metadata', inputPath, outputPath),
  pdfSplitOutline: (inputPath: string, outputDir: string): Promise<string[]> =>
    ipcRenderer.invoke('pdf-split-outline', inputPath, outputDir),
  pdfToImages: (options: PdfToImageOptions): Promise<PdfToImageResult> =>
    ipcRenderer.invoke('pdf-to-images', options),
  pdfOrganize: (inputPath: string, outputPath: string, pages: PageSpec[]): Promise<string> =>
    ipcRenderer.invoke('pdf-organize', inputPath, outputPath, pages),
  pdfEncrypt: (inputPath: string, outputPath: string, userPassword: string, options?: EncryptPdfOptions): Promise<string> =>
    ipcRenderer.invoke('pdf-encrypt', inputPath, outputPath, userPassword, options),
  pdfDecrypt: (inputPath: string, outputPath: string, password: string): Promise<{ success: boolean; outputPath?: string; code?: string; error?: string }> =>
    ipcRenderer.invoke('pdf-decrypt', inputPath, outputPath, password),
  pdfThumbnails: (filePath: string, pageIndices: number[], scale?: number): Promise<{ sourceIndex: number; data: string; width: number; height: number }[]> =>
    ipcRenderer.invoke('pdf-thumbnails', filePath, pageIndices, scale),
  postprocessMergePdfs: (outputPaths: string[]): Promise<string> =>
    ipcRenderer.invoke('postprocess-merge-pdfs', outputPaths),
  postprocessZip: (outputPaths: string[], zipPath: string): Promise<string> =>
    ipcRenderer.invoke('postprocess-zip', outputPaths, zipPath),
  pdfPipeline: (options: { inputPaths: string[]; outputPath: string; watermark?: PdfWatermarkOptions; encryptPassword?: string }) =>
    ipcRenderer.invoke('pdf-pipeline', options),
  pdfBatchRun: (options: { tool: string; inputPaths: string[]; outputDir: string; params?: Record<string, unknown> }):
    Promise<{ succeeded: string[]; failed: { inputPath: string; error: string }[] }> =>
    ipcRenderer.invoke('pdf-batch-run', options),
  pdfRecipesList: (): Promise<import('../main/pdf-pipeline').PdfPipelineRecipe[]> =>
    ipcRenderer.invoke('pdf-recipes-list'),
  pdfRecipesSave: (data: unknown): Promise<import('../main/pdf-pipeline').PdfPipelineRecipe[]> =>
    ipcRenderer.invoke('pdf-recipes-save', data),
  pdfRecipesDelete: (id: string): Promise<import('../main/pdf-pipeline').PdfPipelineRecipe[]> =>
    ipcRenderer.invoke('pdf-recipes-delete', id),
  pdfRecipeRun: (options: {
    inputPaths: string[]; outputPath: string; recipe: import('../main/pdf-pipeline').PdfPipelineRecipe; password?: string;
  }): Promise<{ outputPath: string; steps: string[] }> =>
    ipcRenderer.invoke('pdf-recipe-run', options),
  imagesToPdf: (options: ImagesToPdfOptions): Promise<string> =>
    ipcRenderer.invoke('images-to-pdf', options),
  pdfCompress: (inputPath: string, outputPath: string, preset: CompressionPreset): Promise<PdfCompressResult> =>
    ipcRenderer.invoke('pdf-compress', inputPath, outputPath, preset),
  pdfDetectBlank: (inputPath: string): Promise<number[]> =>
    ipcRenderer.invoke('pdf-detect-blank', inputPath),
  pdfAddPageNumbers: (inputPath: string, outputPath: string, pageOptions?: Record<string, unknown>): Promise<string> =>
    ipcRenderer.invoke('pdf-add-page-numbers', inputPath, outputPath, pageOptions),
  pdfNUp: (inputPath: string, outputPath: string, perSheet: 2 | 4): Promise<string> =>
    ipcRenderer.invoke('pdf-nup', inputPath, outputPath, perSheet),
  exportDiagnostics: (): Promise<string | undefined> => ipcRenderer.invoke('export-diagnostics'),
  exportBackup: (): Promise<string | undefined> => ipcRenderer.invoke('export-backup'),
  importBackup: (): Promise<{ ok: boolean; error?: string; backedUpFiles: string[] } | undefined> =>
    ipcRenderer.invoke('import-backup'),
  getHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke('get-history'),
  getLocalStats: (): Promise<LocalStats> => ipcRenderer.invoke('get-local-stats'),
  addHistory: (entry: HistoryEntry): Promise<HistoryEntry[]> => ipcRenderer.invoke('add-history', entry),
  removeHistory: (id: string): Promise<HistoryEntry[]> => ipcRenderer.invoke('remove-history', id),
  clearHistory: (): Promise<HistoryEntry[]> => ipcRenderer.invoke('clear-history'),
  updateHistoryMeta: (id: string, patch: { starred?: boolean; tags?: string[]; note?: string }): Promise<HistoryEntry[]> =>
    ipcRenderer.invoke('update-history-meta', id, patch),
  exportHistory: (format: 'csv' | 'json'): Promise<string | undefined> =>
    ipcRenderer.invoke('export-history', format),
  selectZip: (): Promise<string | undefined> => ipcRenderer.invoke('select-zip'),
  inspectZip: (zipPath: string): Promise<import('../main/archive-service').ZipInspection> =>
    ipcRenderer.invoke('inspect-zip', zipPath),
  zipCleanup: (tempDir: string): Promise<void> => ipcRenderer.invoke('zip-cleanup', tempDir),
  emlInspect: (filePath: string): Promise<{
    subject: string; from: string; to: string; cc: string; date: string;
    attachments: { filename: string; contentType: string; size: number }[];
  }> => ipcRenderer.invoke('eml-inspect', filePath),
  emlExportAttachments: (filePath: string): Promise<string[]> =>
    ipcRenderer.invoke('eml-export-attachments', filePath),
  urlFetchConvert: (rawUrl: string, targetFormat: import('../types').FileFormat): Promise<{
    outputPath: string; title: string; bytes: number;
  }> => ipcRenderer.invoke('url-fetch-convert', rawUrl, targetFormat),

  // v3.6：PDF 表单 / 视觉对比 / 表格工坊 / 图片批处理
  pdfFormInspect: (inputPath: string): Promise<import('../converter/pdf-form').PdfFormInspectResult> =>
    ipcRenderer.invoke('pdf-form-inspect', inputPath),
  pdfFormFill: (options: { inputPath: string; outputPath: string; values: Record<string, string | boolean | string[]>; flatten?: boolean }): Promise<import('../converter/pdf-form').PdfFormFillResult> =>
    ipcRenderer.invoke('pdf-form-fill', options),
  pdfFormBatchFill: (options: import('../converter/pdf-form').PdfFormBatchFillOptions): Promise<import('../converter/pdf-form').PdfFormBatchFillResult> =>
    ipcRenderer.invoke('pdf-form-batch-fill', options),
  pdfFormExtract: (options: import('../converter/pdf-form').PdfFormExtractOptions): Promise<import('../converter/pdf-form').PdfFormExtractResult> =>
    ipcRenderer.invoke('pdf-form-extract', options),
  pdfVisualDiff: (options: import('../converter/pdf-visual-diff').PdfVisualDiffOptions): Promise<import('../converter/pdf-visual-diff').PdfVisualDiffResult> =>
    ipcRenderer.invoke('pdf-visual-diff', options),
  tableInspect: (inputPath: string, sheetName?: string): Promise<import('../converter/table-workbench').TableInspectResult> =>
    ipcRenderer.invoke('table-inspect', inputPath, sheetName),
  tableMerge: (options: import('../converter/table-workbench').TableMergeOptions): Promise<import('../converter/table-workbench').TableMergeResult> =>
    ipcRenderer.invoke('table-merge', options),
  tableSplit: (options: import('../converter/table-workbench').TableSplitOptions): Promise<import('../converter/table-workbench').TableSplitResult> =>
    ipcRenderer.invoke('table-split', options),
  tableClean: (options: import('../converter/table-workbench').TableCleanOptions): Promise<import('../converter/table-workbench').TableCleanResult> =>
    ipcRenderer.invoke('table-clean', options),
  imageBatchProcess: (options: import('../converter/image-batch').ImageBatchOptions): Promise<import('../converter/image-batch').ImageBatchResult> =>
    ipcRenderer.invoke('image-batch-process', options),

  // v3.7 阶段 2：离线 SHA-256 查重存证与安全批量重命名
  fileDedupeScan: (options: import('../converter/file-dedupe').DedupeScanOptions & { rootDir: string }): Promise<import('../converter/file-dedupe').DedupeReport> =>
    ipcRenderer.invoke('file-dedupe-scan', options),
  fileDedupeExport: (options: { report: import('../converter/file-dedupe').DedupeReport; sumsPath?: string; csvPath?: string }): Promise<string[]> =>
    ipcRenderer.invoke('file-dedupe-export', options),
  fileDedupeTrash: (options: { rootDir: string; paths: string[] }): Promise<import('../converter/file-dedupe').TrashFilesResult> =>
    ipcRenderer.invoke('file-dedupe-trash', options),
  batchRenamePreview: (options: import('../converter/batch-rename').BatchRenameOptions): Promise<import('../converter/batch-rename').BatchRenamePreview> =>
    ipcRenderer.invoke('batch-rename-preview', options),
  batchRenameExecute: (options: import('../converter/batch-rename').BatchRenameOptions): Promise<import('../converter/batch-rename').BatchRenameExecutionResult> =>
    ipcRenderer.invoke('batch-rename-execute', options),
  batchRenameHistory: (): Promise<import('../converter/batch-rename').BatchRenameRecord[]> =>
    ipcRenderer.invoke('batch-rename-history'),
  batchRenameUndo: (): Promise<import('../converter/batch-rename').BatchRenameUndoResult> =>
    ipcRenderer.invoke('batch-rename-undo'),

  // v3.8：PDF 批注/贝茨编号/证件与发票 A4 拼版 / 电子书生成器 / 跨阶段工作流
  pdfExtractAnnotations: (options: import('../converter/pdf-annotations').ExtractPdfAnnotationsOptions): Promise<import('../converter/pdf-annotations').ExtractPdfAnnotationsResult> =>
    ipcRenderer.invoke('pdf-extract-annotations', options),
  pdfBatesNumbering: (options: import('../converter/pdf-bates').BatesNumberingOptions): Promise<import('../converter/pdf-bates').BatesNumberingResult> =>
    ipcRenderer.invoke('pdf-bates-numbering', options),
  pdfComposeIdCard: (options: import('../converter/pdf-sheet-composer').IdCardComposeOptions): Promise<string> =>
    ipcRenderer.invoke('pdf-compose-id-card', options),
  pdfComposeReceipts: (options: import('../converter/pdf-sheet-composer').ReceiptGridOptions): Promise<{ outputPath: string; itemCount: number; sheetCount: number }> =>
    ipcRenderer.invoke('pdf-compose-receipts', options),
  bookBuild: (options: import('../converter/book-builder').BuildBookOptions): Promise<import('../converter/book-builder').BuildBookResult> =>
    ipcRenderer.invoke('book-build', options),
  workflowsList: (): Promise<import('../main/workflow-store').ConversionWorkflow[]> =>
    ipcRenderer.invoke('workflows-list'),
  workflowsSave: (raw: unknown): Promise<import('../main/workflow-store').ConversionWorkflow[]> =>
    ipcRenderer.invoke('workflows-save', raw),
  workflowsDelete: (id: string): Promise<import('../main/workflow-store').ConversionWorkflow[]> =>
    ipcRenderer.invoke('workflows-delete', id),
  workflowRun: (workflowIdOrName: string, inputPaths: string[], outputDir: string): Promise<import('../main/workflow-store').WorkflowRunResult> =>
    ipcRenderer.invoke('workflow-run', workflowIdOrName, inputPaths, outputDir),
  workflowExport: (idOrName: string, outputPath: string): Promise<import('../main/workflow-store').ConversionWorkflow> =>
    ipcRenderer.invoke('workflow-export', idOrName, outputPath),
  workflowImport: (filePath: string): Promise<import('../main/workflow-store').ConversionWorkflow> =>
    ipcRenderer.invoke('workflow-import', filePath),

  // v4.0：外发前合规体检 & 团队规范包
  preflightAudit: (inputPaths: string[], options?: import('../converter/preflight-audit').PreflightAuditOptions): Promise<import('../converter/preflight-audit').PreflightReport> =>
    ipcRenderer.invoke('preflight-audit', inputPaths, options),
  preflightExport: (report: import('../converter/preflight-audit').PreflightReport, format: import('../converter/preflight-audit').PreflightExportFormat, outputPath: string): Promise<string> =>
    ipcRenderer.invoke('preflight-export', report, format, outputPath),
  preflightFixSafe: (inputPaths: string[], outputDir: string): Promise<import('../converter/preflight-audit').PreflightSafeFixResult> =>
    ipcRenderer.invoke('preflight-fix-safe', inputPaths, outputDir),
  bundleExport: (outputPath: string): Promise<import('../main/bundle-service').WorkspaceBundle> =>
    ipcRenderer.invoke('bundle-export', outputPath),
  bundlePreview: (bundlePath: string): Promise<import('../main/bundle-service').BundleImportPreview> =>
    ipcRenderer.invoke('bundle-preview', bundlePath),
  bundleImport: (bundlePath: string, conflictPolicy?: import('../main/bundle-service').BundleConflictPolicy): Promise<{ importedPresets: number; importedRecipes: number; importedWorkflows: number; skippedConflicts: number }> =>
    ipcRenderer.invoke('bundle-import', bundlePath, conflictPolicy),

  // v4.8 & v4.9 扩展能力
  officeMetaInspect: (filePath: string): Promise<import('../converter/office-metadata').OfficeMetadataInfo> =>
    ipcRenderer.invoke('office-meta-inspect', filePath),
  officeMetaStrip: (inputPath: string, outputPath: string): Promise<import('../converter/office-metadata').StripOfficeMetadataResult> =>
    ipcRenderer.invoke('office-meta-strip', inputPath, outputPath),
  pdfCoverToc: (options: import('../converter/pdf-cover-toc').PdfCoverTocOptions): Promise<import('../converter/pdf-cover-toc').PdfCoverTocResult> =>
    ipcRenderer.invoke('pdf-cover-toc', options),
  deliveryPackage: (options: import('../converter/delivery-packager').DeliveryPackOptions): Promise<import('../converter/delivery-packager').DeliveryPackResult> =>
    ipcRenderer.invoke('delivery-package', options),
  tablePrivacyProfile: (filePath: string): Promise<import('../converter/table-privacy').TableProfileResult> =>
    ipcRenderer.invoke('table-privacy-profile', filePath),
  tablePrivacyMask: (options: import('../converter/table-privacy').TableMaskOptions): Promise<import('../converter/table-privacy').TableMaskResult> =>
    ipcRenderer.invoke('table-privacy-mask', options),
  imageContactSheet: (options: import('../converter/image-contact-sheet').ContactSheetOptions): Promise<import('../converter/image-contact-sheet').ContactSheetResult> =>
    ipcRenderer.invoke('image-contact-sheet', options),
  pdfAnalyze: (filePath: string): Promise<import('../converter/pdf-analyzer').PdfAnalysisReport> =>
    ipcRenderer.invoke('pdf-analyze', filePath),
  pdfSideBySide: (options: import('../converter/pdf-side-by-side').PdfSideBySideOptions): Promise<import('../converter/pdf-side-by-side').PdfSideBySideResult> =>
    ipcRenderer.invoke('pdf-side-by-side', options),
  dataDiff: (leftPath: string, rightPath: string): Promise<import('../converter/data-diff').DataDiffResult> =>
    ipcRenderer.invoke('data-diff', leftPath, rightPath),
  textClean: (content: string, options?: import('../converter/text-cleaner').TextCleanOptions): Promise<import('../converter/text-cleaner').TextCleanResult> =>
    ipcRenderer.invoke('text-clean', content, options),
  staticSiteBuild: (options: import('../converter/static-site-builder').StaticSiteOptions): Promise<import('../converter/static-site-builder').StaticSiteResult> =>
    ipcRenderer.invoke('static-site-build', options),
  dirTreeReport: (rootDir: string): Promise<import('../converter/dir-tree-report').DirTreeReport> =>
    ipcRenderer.invoke('dir-tree-report', rootDir),
  pdfSeamStamp: (options: import('../converter/pdf-seam-stamp').PdfSeamStampOptions): Promise<import('../converter/pdf-seam-stamp').PdfSeamStampResult> =>
    ipcRenderer.invoke('pdf-seam-stamp', options),
  mdSlidesCompile: (options: import('../converter/md-slides').MdSlidesOptions): Promise<import('../converter/md-slides').MdSlidesResult> =>
    ipcRenderer.invoke('md-slides-compile', options),
  mdSlidesBuild: (inputPath: string, outputPath: string, title?: string, theme?: 'light' | 'dark'): Promise<import('../converter/md-slides').MdSlidesResult & { outputPath: string }> =>
    ipcRenderer.invoke('md-slides-build', inputPath, outputPath, title, theme),
  tableSummary: (filePath: string, groupBy: string, valueColumn?: string): Promise<import('../converter/table-summary').TableSummaryResult> =>
    ipcRenderer.invoke('table-summary', filePath, groupBy, valueColumn),
  tableSummaryExport: (
    result: import('../converter/table-summary').TableSummaryResult,
    outputPath: string,
    format: import('../converter/table-summary').TableSummaryExportFormat
  ): Promise<string> =>
    ipcRenderer.invoke('table-summary-export', result, outputPath, format),
  schemaInfer: (samplePath: string): Promise<import('../converter/schema-validator').SimpleJsonSchema> =>
    ipcRenderer.invoke('schema-infer', samplePath),
  schemaValidate: (
    targetPath: string,
    schema: import('../converter/schema-validator').SimpleJsonSchema
  ): Promise<import('../converter/schema-validator').SchemaValidationResult> =>
    ipcRenderer.invoke('schema-validate', targetPath, schema),
  schemaValidateFiles: (
    filePaths: string[],
    schema: import('../converter/schema-validator').SimpleJsonSchema
  ): Promise<import('../converter/schema-validator').BatchSchemaValidationResult> =>
    ipcRenderer.invoke('schema-validate-files', filePaths, schema),
  filenameLint: (rootDir: string): Promise<import('../converter/filename-lint').FilenameLintResult> =>
    ipcRenderer.invoke('filename-lint', rootDir),
  filenameLintFixPlan: (rootDir: string): Promise<import('../converter/filename-lint').FilenameLintFixPlan> =>
    ipcRenderer.invoke('filename-lint-fix-plan', rootDir),
  filenameLintApplyFix: (
    items: import('../converter/filename-lint').FilenameLintFixItem[]
  ): Promise<import('../converter/filename-lint').FilenameLintFixResult> =>
    ipcRenderer.invoke('filename-lint-apply-fix', items),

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
  },

  onThemeChanged: (callback: (theme: { mode: AppSettings['themeMode']; resolved: 'light' | 'dark' }) => void) => {
    ipcRenderer.on('theme-changed', (_, theme) => callback(theme));
  },

  removeThemeChangedListener: () => {
    ipcRenderer.removeAllListeners('theme-changed');
  },

  onMiniShortcutStatus: (callback: (status: { ok: boolean; message: string }) => void) => {
    ipcRenderer.on('mini-shortcut-status', (_, status) => callback(status));
  },
  onContextMenuStatus: (callback: (status: { ok: boolean; message: string }) => void) => {
    ipcRenderer.on('context-menu-status', (_, status) => callback(status));
  },

  onJobsSnapshot: (callback: (snapshot: JobQueueSnapshot) => void) => {
    ipcRenderer.on('jobs-snapshot', (_, snapshot) => callback(snapshot));
  },
  removeJobsSnapshotListener: () => {
    ipcRenderer.removeAllListeners('jobs-snapshot');
  },

  // v3.3 阶段 4：聚合通知点击展开任务中心 / Jump List & Dock 快捷导航
  onOpenTaskCenter: (callback: () => void) => {
    ipcRenderer.on('open-task-center', () => callback());
  },
  removeOpenTaskCenterListener: () => {
    ipcRenderer.removeAllListeners('open-task-center');
  },
  onShellNav: (callback: (key: 'convert' | 'pdf-toolbox' | 'tasks' | 'redact') => void) => {
    ipcRenderer.on('shell-nav', (_, key) => callback(key));
  },
  removeShellNavListener: () => {
    ipcRenderer.removeAllListeners('shell-nav');
  }
});
