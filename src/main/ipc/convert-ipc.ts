/**
 * 转换领域 IPC：转换队列、预览、脱敏、轻量编辑、文档工具、OCR、ZIP/EML/URL 导入。
 */
import { app, dialog, ipcMain, OpenDialogOptions, SaveDialogOptions, shell } from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { detectFormat, resolveOutputDirFromMode } from '../../converter';
import { createFileInfo } from '../../types';
import { parseEmlFile, exportEmlAttachments, safeAttachmentName } from '../../converter/eml-converter';
import { fetchWebPage } from '../url-fetcher';
import { readPreviewContent } from '../preview-service';
import {
  inspectZip, createZipTempDir, cleanupZipTempDir, ZipInspection
} from '../archive-service';
import { readTextWithEncoding } from '../../converter/text-encoding';
import { exportRedactedFile, MAX_SCAN_CHARS, RedactMatch, RedactRuleConfig, scanSensitiveText } from '../../converter/redact-service';
import { exportEditedContent, MAX_EDIT_BYTES } from '../edit-service';
import { analyzeDocuments, exportStatsCsv, exportStatsMarkdown } from '../../converter/doc-stats';
import { splitDocumentFile, mergeDocumentFiles, findAvailableOutputPath, DocSplitMode, MergeOptions } from '../../converter/doc-split-merge';
import { extractDocText } from '../../converter/doc-text';
import { diffDocuments, renderDiffReportHtml, DocDiffResult, DiffOptions } from '../../converter/doc-diff';
import {
  DEFAULT_OCR_THRESHOLD, DEFAULT_OCR_LANGUAGE, BatchImageOcrRunRequest, deleteOcrLanguage, importOcrLanguage,
  listOcrLanguages, OcrResult, OcrRunOptions, runBatchOcr, runOcr
} from '../../converter/ocr-service';
import { extractEmbeddedAssets } from '../../converter/asset-extractor';
import {
  analyzeMailMerge, MailMergeTargetFormat, previewMailMergeRow, runMailMerge
} from '../../converter/mail-merge';
import {
  dryRunDocReplace, exportSearchCsv, exportSearchMarkdown, replaceDocumentsInCopy,
  searchDocuments, writeSearchExport, DocReplaceOptions, DocSearchOptions
} from '../../converter/doc-search';
import {
  cleanTable, inspectTable, mergeTables, splitTable,
  TableCleanOptions, TableMergeOptions, TableSplitOptions
} from '../../converter/table-workbench';
import { ImageBatchOptions, processImageBatch } from '../../converter/image-batch';
import {
  OcrOutputFormat, PdfOcrResult, PdfOcrRunRequest, ocrExtensionForFormat, runPdfOcr
} from '../../converter/pdf-ocr';
import { renderHtmlToPdf } from '../pdf-renderer';
import { buildBook, BuildBookOptions } from '../../converter/book-builder';
import { deleteWorkflow, executeWorkflow, loadWorkflows, upsertWorkflow } from '../workflow-store';
import { loadSettings } from '../settings-store';
import { loadHistory } from '../history-store';
import { checkDuplicates, DuplicateCheckItem, DuplicateCheckResult } from '../duplicate-check';
import { DedupeReport, exportDedupeReport, findDuplicateFiles, trashDuplicateFiles } from '../../converter/file-dedupe';
import {
  BatchRenameOptions, BatchRenameRecord, executeBatchRename, loadRenameHistory, previewBatchRename,
  saveRenameHistory, undoBatchRename
} from '../../converter/batch-rename';
import { ConversionOptions, ConversionResult, FileFormat, PreviewContent } from '../../types';
import { IpcContext } from './context';
import { getAppDatasInfo } from './system-ipc';
import { assertEnum, assertNonEmptyString, assertObject } from './validate';

/** v2.8：当前活动 .zip 临时解压目录集合，退出前统一清理 */
const zipTempDirs = new Set<string>();
export function cleanupAllZipTempDirs(): void {
  for (const dir of Array.from(zipTempDirs)) cleanupZipTempDir(dir);
  zipTempDirs.clear();
}

const getOcrCacheDir = () => path.join(app.getPath('userData'), 'ocr-languages');

/** v3.4 阶段 3：进行中的 OCR 任务取消令牌与进度回传 */
const cancelledOcrTasks = new Set<string>();
/** v3.5 阶段 2：进行中的邮件合并任务取消令牌 */
const cancelledMailMergeTasks = new Set<string>();
export function clearOcrCancelTokens(): void {
  cancelledOcrTasks.clear();
}

export function registerConvertIpc(ctx: IpcContext): void {
  /* ========== 转换与队列 ========== */

  ipcMain.handle('convert-file', async (_event, inputPath: string, options: ConversionOptions) => {
    assertNonEmptyString(inputPath, '输入文件路径');
    assertObject(options, '转换选项');
    const { jobId, done } = ctx.jobQueue.submit({ source: 'manual', inputPath, options });
    const result = await done;
    return { ...result, jobId };
  });

  ipcMain.handle('job-cancel', async (_event, jobId: string): Promise<boolean> => ctx.jobQueue.cancelJob(jobId));
  ipcMain.handle('job-status', async (_event, jobId: string) => ctx.jobQueue.getJob(jobId));
  ipcMain.handle('job-list', async () => ctx.jobQueue.listJobs());

  /* ========== v3.2：全局任务队列可视化与防重复检测 ========== */

  ipcMain.handle('jobs-list', async () => ctx.jobQueue.getSnapshot());
  ipcMain.handle('jobs-check-duplicates', async (
    _event, items: DuplicateCheckItem[]
  ): Promise<DuplicateCheckResult[]> => {
    return checkDuplicates(Array.isArray(items) ? items : [], {
      findActiveDuplicate: key => ctx.jobQueue.findActiveDuplicate(key),
      history: loadHistory(app.getPath('userData'))
    });
  });
  ipcMain.handle('jobs-cancel', async (_event, jobId: string): Promise<boolean> => {
    assertNonEmptyString(jobId, '任务 ID');
    return ctx.jobQueue.cancelJob(jobId);
  });
  ipcMain.handle('jobs-move-front', async (_event, jobId: string): Promise<boolean> => {
    assertNonEmptyString(jobId, '任务 ID');
    return ctx.jobQueue.movePendingToFront(jobId);
  });
  ipcMain.handle('jobs-retry', async (_event, jobId: string): Promise<boolean> => {
    assertNonEmptyString(jobId, '任务 ID');
    const job = ctx.jobQueue.getJob(jobId);
    if (!job) return false;
    ctx.jobQueue.submit({
      source: job.source,
      inputPath: job.inputPath,
      options: job.options,
      sourceFingerprint: job.sourceFingerprint
    }, { allowDuplicate: true });
    return true;
  });
  ipcMain.handle('jobs-pause', async (): Promise<void> => ctx.jobQueue.pause());
  ipcMain.handle('jobs-resume', async (): Promise<void> => ctx.jobQueue.resume());
  ipcMain.handle('jobs-cancel-pending', async (): Promise<number> => ctx.jobQueue.cancelAllPending());
  ipcMain.handle('jobs-clear-finished', async (): Promise<number> => ctx.jobQueue.clearFinished());

  ipcMain.handle('get-file-info', async (_event, filePath: string) => {
    try {
      const stats = fs.statSync(filePath);
      const format = detectFormat(filePath);
      return { ...createFileInfo(filePath, path.basename(filePath), format, stats.size), mtimeMs: stats.mtimeMs };
    } catch (error) {
      throw error instanceof Error ? error : new Error('无法读取文件信息');
    }
  });

  ipcMain.handle('read-preview-content', async (_event, filePath: string): Promise<PreviewContent> => {
    return readPreviewContent(filePath);
  });

  /** 另存为文件选择框，供脱敏副本与轻量编辑另存使用 */
  ipcMain.handle('select-save-path', async (
    _event, defaultName: string, extensions?: string[]
  ): Promise<string | undefined> => {
    const options: SaveDialogOptions = {
      title: ctx.t('dialogSelectSavePath'),
      defaultPath: defaultName,
      filters: extensions && extensions.length > 0 ? [{ name: ctx.t('dialogSelectFiles'), extensions }] : undefined
    };
    const result = ctx.getMainWindow()
      ? await dialog.showSaveDialog(ctx.getMainWindow()!, options)
      : await dialog.showSaveDialog(options);
    return result.canceled ? undefined : result.filePath;
  });

  /* ========== v2.5 阶段 1：离线隐私脱敏 ========== */

  ipcMain.handle('redact-scan', async (
    _event, filePath: string, rules: RedactRuleConfig
  ): Promise<{ text: string; matches: RedactMatch[]; truncated: boolean }> => {
    const stat = fs.statSync(filePath);
    if (stat.size > 5 * 1024 * 1024) {
      throw new Error('文件超过 5 MB 上限，暂不支持文本脱敏扫描');
    }
    const text = readTextWithEncoding(filePath);
    const truncated = text.length > MAX_SCAN_CHARS;
    return { text: truncated ? text.slice(0, MAX_SCAN_CHARS) : text, matches: scanSensitiveText(text, rules), truncated };
  });

  ipcMain.handle('redact-apply', async (
    _event, filePath: string, matches: RedactMatch[], outputPath?: string
  ): Promise<string> => exportRedactedFile(filePath, matches, readTextWithEncoding, outputPath));

  /* ========== v2.5 阶段 2：Markdown / 文本轻量编辑与重导出 ========== */

  ipcMain.handle('edit-read', async (
    _event, filePath: string
  ): Promise<{ content: string; truncated: boolean }> => {
    const stat = fs.statSync(filePath);
    if (stat.size > MAX_EDIT_BYTES) throw new Error('文件超过 10 MB 上限，暂不支持在线编辑');
    const content = readTextWithEncoding(filePath);
    return { content, truncated: false };
  });

  ipcMain.handle('edit-save', async (_event, filePath: string, content: string): Promise<void> => {
    if (Buffer.byteLength(content, 'utf-8') > MAX_EDIT_BYTES) throw new Error('内容超过 10 MB 上限，无法保存');
    fs.writeFileSync(filePath, content, 'utf-8');
  });

  ipcMain.handle('edit-export', async (
    _event, sourcePath: string, content: string, targetFormat: 'pdf' | 'docx' | 'html', outputPath: string
  ): Promise<ConversionResult> => exportEditedContent(
    { sourcePath, content, targetFormat, outputPath },
    (inputPath, options) => ctx.converter.convert(inputPath, options)
  ));

  /* ========== v2.7 阶段 1：批量字数统计 + 长文档拆合 ========== */

  ipcMain.handle('doc-stats-analyze', async (_event, filePaths: string[]) => {
    return analyzeDocuments(filePaths);
  });

  ipcMain.handle('doc-stats-export', async (
    _event, filePaths: string[], format: 'csv' | 'md', outputPath: string
  ): Promise<string> => {
    assertEnum(format, ['csv', 'md'] as const, '导出格式');
    assertNonEmptyString(outputPath, '输出路径');
    const summary = await analyzeDocuments(filePaths);
    const content = format === 'csv' ? exportStatsCsv(summary) : exportStatsMarkdown(summary);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, content, 'utf-8');
    return outputPath;
  });

  ipcMain.handle('doc-split', async (
    _event, filePath: string, outputDir: string, mode: DocSplitMode
  ): Promise<string[]> => splitDocumentFile(filePath, outputDir, mode));

  ipcMain.handle('doc-merge', async (
    _event, filePaths: string[], outputPath: string, options: MergeOptions
  ): Promise<string> => mergeDocumentFiles(filePaths, outputPath, options));

  /** 跨格式纯文本提取，供文档 Diff 与共享读取使用 */
  ipcMain.handle('doc-extract-text', async (_event, filePath: string) => extractDocText(filePath));

  /* ========== v2.7 阶段 2：两份文档差异对比 ========== */

  ipcMain.handle('doc-diff', async (
    _event, leftPath: string, rightPath: string, options: DiffOptions
  ): Promise<DocDiffResult> => diffDocuments(leftPath, rightPath, options));

  ipcMain.handle('doc-diff-export', async (
    _event, result: DocDiffResult, leftName: string, rightName: string,
    format: 'html' | 'pdf', outputPath: string
  ): Promise<string> => {
    assertEnum(format, ['html', 'pdf'] as const, '导出格式');
    assertNonEmptyString(outputPath, '输出路径');
    const html = renderDiffReportHtml(result, leftName, rightName);
    if (format === 'html') {
      fs.writeFileSync(outputPath, html, 'utf-8');
      return outputPath;
    }
    const pdf = await renderHtmlToPdf(html, { targetFormat: 'pdf', margins: 'narrow', pageOrientation: 'landscape' });
    fs.writeFileSync(outputPath, pdf);
    return outputPath;
  });

  /* ========== v2.7 阶段 3：OCR 低置信度校对 ========== */

  ipcMain.handle('ocr-languages-list', async () => listOcrLanguages(getOcrCacheDir()));

  ipcMain.handle('ocr-language-import', async () => {
    const options: OpenDialogOptions = {
      title: '导入 OCR 语言包 (.traineddata)',
      properties: ['openFile'],
      filters: [{ name: 'Tesseract 语言包', extensions: ['traineddata'] }]
    };
    const picked = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);
    if (picked.canceled || picked.filePaths.length === 0) return undefined;
    return importOcrLanguage(getOcrCacheDir(), picked.filePaths[0]);
  });

  ipcMain.handle('ocr-language-delete', async (_event, code: string) => {
    deleteOcrLanguage(getOcrCacheDir(), code);
  });

  ipcMain.handle('ocr-run', async (
    _event, imagePath: string, options: OcrRunOptions = {}
  ): Promise<{ result: OcrResult; outputPath: string }> => {
    const result = await runOcr(imagePath, {
      ...options,
      cachePath: getOcrCacheDir(),
      language: options.language || DEFAULT_OCR_LANGUAGE,
      threshold: options.threshold ?? DEFAULT_OCR_THRESHOLD
    });
    const base = path.basename(imagePath, path.extname(imagePath));
    const target = findAvailableOutputPath(path.join(path.dirname(imagePath), `${base}-ocr.txt`));
    fs.writeFileSync(target, result.text, 'utf-8');
    return { result, outputPath: target };
  });

  /* ========== v3.4 阶段 3：扫描件 PDF OCR 与多图批量 OCR ========== */

  const reportOcrProgress = <T extends object>(taskId: string, info: T): void => {
    ctx.getMainWindow()?.webContents.send('ocr-progress', { ...info, taskId });
  };

  ipcMain.handle('ocr-pdf-run', async (
    _event, taskId: string, inputPath: string, options: PdfOcrRunRequest = {} as PdfOcrRunRequest
  ): Promise<PdfOcrResult> => {
    assertNonEmptyString(taskId, '任务 ID');
    assertNonEmptyString(inputPath, 'PDF 路径');
    assertObject(options, 'OCR 选项');
    const format: OcrOutputFormat = ['searchable-pdf', 'md', 'docx', 'txt'].includes(options.outputFormat)
      ? options.outputFormat : 'searchable-pdf';
    const base = path.basename(inputPath, path.extname(inputPath));
    const outputPath = options.outputPath
      || findAvailableOutputPath(path.join(path.dirname(inputPath), `${base}-ocr.${ocrExtensionForFormat(format)}`));
    cancelledOcrTasks.delete(taskId);
    try {
      return await runPdfOcr({
        inputPath,
        language: options.language || DEFAULT_OCR_LANGUAGE,
        threshold: options.threshold ?? DEFAULT_OCR_THRESHOLD,
        pageRanges: options.pageRanges,
        scale: options.scale === 1.5 ? 1.5 : 2,
        outputFormat: format,
        outputPath,
        langPath: options.langPath,
        cachePath: getOcrCacheDir(),
        onProgress: info => reportOcrProgress(taskId, info),
        isCancelled: () => cancelledOcrTasks.has(taskId)
      });
    } finally {
      cancelledOcrTasks.delete(taskId);
    }
  });

  ipcMain.handle('ocr-pdf-cancel', async (_event, taskId: string): Promise<void> => {
    if (typeof taskId === 'string' && taskId) cancelledOcrTasks.add(taskId);
  });

  ipcMain.handle('ocr-batch-run', async (
    _event, taskId: string, options: BatchImageOcrRunRequest = {} as BatchImageOcrRunRequest
  ) => {
    assertNonEmptyString(taskId, '任务 ID');
    assertObject(options, '批量 OCR 选项');
    const inputPaths = Array.isArray(options.inputPaths)
      ? options.inputPaths.filter((p): p is string => typeof p === 'string' && p.length > 0)
      : [];
    if (inputPaths.length === 0) throw new Error('请至少选择一张图片');
    assertNonEmptyString(options.outputDir, '输出目录');
    const format = options.outputFormat === 'docx' ? 'docx' : options.outputFormat === 'md' ? 'md' : 'txt';
    cancelledOcrTasks.delete(taskId);
    try {
      return await runBatchOcr({
        inputPaths,
        language: options.language || DEFAULT_OCR_LANGUAGE,
        threshold: options.threshold ?? DEFAULT_OCR_THRESHOLD,
        mergeIntoSingle: Boolean(options.mergeIntoSingle),
        outputFormat: format,
        outputDir: options.outputDir,
        langPath: options.langPath,
        cachePath: getOcrCacheDir(),
        onProgress: info => reportOcrProgress(taskId, info),
        isCancelled: () => cancelledOcrTasks.has(taskId)
      });
    } finally {
      cancelledOcrTasks.delete(taskId);
    }
  });

  /* ========== v2.8 阶段 1：.zip 压缩包安全解压与直转 ========== */

  ipcMain.handle('inspect-zip', async (_event, zipPath: string): Promise<ZipInspection> => {
    assertNonEmptyString(zipPath, '压缩包路径');
    // 每次检查新的压缩包前清理旧的临时目录，避免累积残留
    cleanupAllZipTempDirs();
    const tempDir = createZipTempDir();
    zipTempDirs.add(tempDir);
    try {
      return await inspectZip(zipPath, tempDir);
    } catch (error) {
      cleanupZipTempDir(tempDir);
      zipTempDirs.delete(tempDir);
      throw error;
    }
  });

  ipcMain.handle('zip-cleanup', async (_event, tempDir: string): Promise<void> => {
    cleanupZipTempDir(tempDir);
    zipTempDirs.delete(tempDir);
  });

  /* ========== v2.8 阶段 2：.eml 附件导出与主动 URL 离线保存 ========== */

  ipcMain.handle('eml-inspect', async (_event, filePath: string) => {
    const parsed = await parseEmlFile(filePath);
    return {
      subject: parsed.subject,
      from: parsed.from,
      to: parsed.to,
      cc: parsed.cc,
      date: parsed.date,
      attachments: parsed.attachments
    };
  });

  ipcMain.handle('eml-export-attachments', async (_event, filePath: string): Promise<string[]> => {
    const base = filePath.slice(0, filePath.length - path.extname(filePath).length);
    const outDir = `${base}_attachments`;
    const written = await exportEmlAttachments(filePath, outDir);
    return written;
  });

  /* ========== v3.4 阶段 4：文档内嵌图片一键提取 ========== */

  ipcMain.handle('assets-extract', async (
    _event, options: { inputPath: string; outputDir?: string; zipPath?: string }
  ) => {
    assertObject(options, '图片提取选项');
    return extractEmbeddedAssets({
      inputPath: assertNonEmptyString(options.inputPath, '文档路径'),
      outputDir: typeof options.outputDir === 'string' && options.outputDir ? options.outputDir : undefined,
      zipPath: typeof options.zipPath === 'string' && options.zipPath ? options.zipPath : undefined
    });
  });

  /* ========== v3.5 阶段 2：离线模板批量生成（Mail Merge） ========== */

  const parseMailMergeBase = (raw: Record<string, unknown>) => {
    const target = raw.targetFormat;
    if (target !== 'pdf' && target !== 'docx' && target !== 'html' && target !== 'md') {
      throw new Error('目标格式仅支持 pdf / docx / html / md');
    }
    return {
      templatePath: assertNonEmptyString(raw.templatePath, '模板路径'),
      dataPath: assertNonEmptyString(raw.dataPath, '数据文件路径'),
      sheetName: typeof raw.sheetName === 'string' && raw.sheetName.trim() ? raw.sheetName.trim() : undefined,
      rowRange: typeof raw.rowRange === 'string' && raw.rowRange.trim() ? raw.rowRange.trim() : undefined
    };
  };

  ipcMain.handle('mail-merge-analyze', async (_event, options: Record<string, unknown>) => {
    assertObject(options, '邮件合并选项');
    return analyzeMailMerge(parseMailMergeBase(options));
  });

  ipcMain.handle('mail-merge-preview', async (_event, options: Record<string, unknown>) => {
    assertObject(options, '邮件合并预览选项');
    const base = parseMailMergeBase(options);
    return previewMailMergeRow({
      ...base,
      rowIndex: Number(options.rowIndex) || 1,
      nameTemplate: typeof options.nameTemplate === 'string' ? options.nameTemplate : undefined,
      targetFormat: options.targetFormat as MailMergeTargetFormat
    });
  });

  ipcMain.handle('mail-merge-run', async (
    _event, taskId: string, rawOptions: Record<string, unknown>
  ) => {
    assertNonEmptyString(taskId, '任务 ID');
    assertObject(rawOptions, '邮件合并选项');
    const base = parseMailMergeBase(rawOptions);
    const outputDir = assertNonEmptyString(rawOptions.outputDir, '输出目录');
    cancelledMailMergeTasks.delete(taskId);
    try {
      return await runMailMerge({
        ...base,
        outputDir,
        targetFormat: rawOptions.targetFormat as MailMergeTargetFormat,
        nameTemplate: typeof rawOptions.nameTemplate === 'string' ? rawOptions.nameTemplate : undefined,
        packAsZip: rawOptions.packAsZip === true,
        maxRows: typeof rawOptions.maxRows === 'number' ? rawOptions.maxRows : undefined,
        htmlToPdf: renderHtmlToPdf,
        onProgress: info => {
          ctx.getMainWindow()?.webContents.send('mail-merge-progress', { ...info, taskId });
        },
        isCancelled: () => cancelledMailMergeTasks.has(taskId)
      });
    } finally {
      cancelledMailMergeTasks.delete(taskId);
    }
  });

  ipcMain.handle('mail-merge-cancel', async (_event, taskId: string): Promise<void> => {
    if (typeof taskId === 'string' && taskId) cancelledMailMergeTasks.add(taskId);
  });

  /* ========== v3.5 阶段 3：跨格式离线全文检索与安全批量替换 ========== */

  const parseDocSearchOptions = (
    raw: Record<string, unknown>, withReplacement: boolean
  ): DocSearchOptions & { replacement?: string } => {
    const inputPaths = Array.isArray(raw.inputPaths)
      ? raw.inputPaths
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];
    if (inputPaths.length === 0) throw new Error('请选择要检索的文件或目录');
    const query = assertNonEmptyString(raw.query, '检索关键词');
    const extensions = Array.isArray(raw.extensions)
      ? raw.extensions.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : undefined;
    const maxHits = typeof raw.maxHitsPerFile === 'number' && Number.isFinite(raw.maxHitsPerFile)
      && raw.maxHitsPerFile > 0 ? Math.floor(raw.maxHitsPerFile) : undefined;
    const parsed: DocSearchOptions & { replacement?: string } = {
      inputPaths,
      query,
      isRegex: raw.isRegex === true,
      ignoreCase: raw.ignoreCase === true,
      wholeWord: raw.wholeWord === true,
      extensions,
      maxHitsPerFile: maxHits
    };
    if (withReplacement) {
      if (typeof raw.replacement !== 'string') throw new Error('缺少替换文本');
      parsed.replacement = raw.replacement;
    }
    return parsed;
  };

  ipcMain.handle('doc-search', async (_event, rawOptions: Record<string, unknown>) => {
    assertObject(rawOptions, '检索选项');
    return searchDocuments(parseDocSearchOptions(rawOptions, false));
  });

  ipcMain.handle('doc-search-export', async (
    _event, result: unknown, format: 'csv' | 'md', outputPath: string
  ): Promise<string> => {
    assertObject(result, '检索结果');
    const fmt = assertEnum(format, ['csv', 'md'] as const, '导出格式');
    const target = assertNonEmptyString(outputPath, '导出路径');
    const typed = result as import('../../converter/doc-search').DocSearchResult;
    const content = fmt === 'csv' ? exportSearchCsv(typed) : exportSearchMarkdown(typed);
    return writeSearchExport(content, target);
  });

  ipcMain.handle('doc-replace-dry-run', async (_event, rawOptions: Record<string, unknown>) => {
    assertObject(rawOptions, '替换选项');
    const parsed = parseDocSearchOptions(rawOptions, true) as DocReplaceOptions;
    return dryRunDocReplace(parsed);
  });

  ipcMain.handle('doc-replace-run', async (_event, rawOptions: Record<string, unknown>) => {
    assertObject(rawOptions, '替换选项');
    const parsed = parseDocSearchOptions(rawOptions, true) as DocReplaceOptions;
    const outputDir = assertNonEmptyString(rawOptions.outputDir, '副本输出目录');
    return replaceDocumentsInCopy({ ...parsed, outputDir });
  });

  /* ========== v3.6 阶段 2 & 3：离线表格数据工坊与图片批处理 ========== */

  ipcMain.handle('table-inspect', async (_event, inputPath: string, sheetName?: string) =>
    inspectTable(assertNonEmptyString(inputPath, '表格路径'), typeof sheetName === 'string' ? sheetName : undefined));

  ipcMain.handle('table-merge', async (_event, options: TableMergeOptions) => {
    assertObject(options, '表格合并参数');
    return mergeTables({
      ...options,
      inputPaths: Array.isArray(options.inputPaths) ? options.inputPaths : [],
      outputPath: assertNonEmptyString(options.outputPath, '输出路径')
    });
  });

  ipcMain.handle('table-split', async (_event, options: TableSplitOptions) => {
    assertObject(options, '表格拆分参数');
    return splitTable({
      ...options,
      inputPath: assertNonEmptyString(options.inputPath, '表格路径'),
      outputDir: assertNonEmptyString(options.outputDir, '输出目录')
    });
  });

  ipcMain.handle('table-clean', async (_event, options: TableCleanOptions) => {
    assertObject(options, '表格清洗参数');
    return cleanTable({
      ...options,
      inputPath: assertNonEmptyString(options.inputPath, '表格路径'),
      outputPath: assertNonEmptyString(options.outputPath, '输出路径')
    });
  });

  ipcMain.handle('image-batch-process', async (_event, options: ImageBatchOptions) => {
    assertObject(options, '图片批处理参数');
    return processImageBatch({
      ...options,
      inputPaths: Array.isArray(options.inputPaths) ? options.inputPaths : [],
      outputDir: assertNonEmptyString(options.outputDir, '输出目录')
    });
  });

  /* ========== v3.7 阶段 2：离线 SHA-256 查重存证与安全批量重命名 ========== */

  const renameHistoryPath = () => path.join(app.getPath('userData'), 'rename-history.json');
  const parseBatchRenameOptions = (raw: unknown): BatchRenameOptions => {
    const obj = assertObject<Record<string, unknown>>(raw, '重命名参数');
    return {
      files: Array.isArray(obj.files) ? obj.files.filter((f): f is string => typeof f === 'string') : [],
      rule: obj.rule && typeof obj.rule === 'object' && !Array.isArray(obj.rule)
        ? obj.rule as BatchRenameOptions['rule']
        : {},
      today: typeof obj.today === 'string' ? obj.today : undefined
    };
  };

  ipcMain.handle('file-dedupe-scan', async (_event, rawOptions: Record<string, unknown>) => {
    const opts = assertObject<Record<string, unknown>>(rawOptions, '查重参数');
    const rootDir = assertNonEmptyString(opts.rootDir, '扫描目录');
    return findDuplicateFiles(rootDir, {
      recursive: opts.recursive !== false,
      maxFiles: typeof opts.maxFiles === 'number' && Number.isFinite(opts.maxFiles) ? opts.maxFiles : undefined
    });
  });

  ipcMain.handle('file-dedupe-export', async (_event, rawOptions: Record<string, unknown>) => {
    const opts = assertObject<Record<string, unknown>>(rawOptions, '查重导出参数');
    const report = opts.report as DedupeReport;
    if (!report || typeof report !== 'object' || !Array.isArray(report.duplicateGroups)) {
      throw new Error('缺少查重结果，请先完成扫描');
    }
    return exportDedupeReport(report, {
      sumsPath: typeof opts.sumsPath === 'string' ? opts.sumsPath : undefined,
      csvPath: typeof opts.csvPath === 'string' ? opts.csvPath : undefined
    });
  });

  ipcMain.handle('file-dedupe-trash', async (_event, rawOptions: Record<string, unknown>) => {
    const opts = assertObject<Record<string, unknown>>(rawOptions, '回收站参数');
    const rootDir = assertNonEmptyString(opts.rootDir, '扫描目录');
    const paths = Array.isArray(opts.paths)
      ? opts.paths.filter((p): p is string => typeof p === 'string')
      : [];
    if (paths.length === 0) throw new Error('请先勾选需要移入回收站的文件');
    return trashDuplicateFiles(paths, {
      rootDir,
      trash: async filePath => { await shell.trashItem(filePath); }
    });
  });

  ipcMain.handle('batch-rename-preview', async (_event, rawOptions: unknown) =>
    previewBatchRename(parseBatchRenameOptions(rawOptions)));

  ipcMain.handle('batch-rename-execute', async (_event, rawOptions: unknown) => {
    const result = executeBatchRename(parseBatchRenameOptions(rawOptions));
    if (result.ok && result.records.length > 0) saveRenameHistory(renameHistoryPath(), result.records);
    return result;
  });

  ipcMain.handle('batch-rename-history', async (): Promise<BatchRenameRecord[]> =>
    loadRenameHistory(renameHistoryPath()));

  ipcMain.handle('batch-rename-undo', async () => {
    const records = loadRenameHistory(renameHistoryPath());
    if (records.length === 0) throw new Error('没有可撤销的重命名记录');
    const result = undoBatchRename(records);
    if (result.restored.length > 0) saveRenameHistory(renameHistoryPath(), result.remaining);
    return result;
  });

  /* ========== v3.8 阶段 2 & 3：电子书生成器 & 跨阶段工作流 ========== */

  ipcMain.handle('book-build', async (_event, options: BuildBookOptions) => {
    assertObject(options, '电子书参数');
    return buildBook({
      ...options,
      outputPath: assertNonEmptyString(options.outputPath, '输出路径'),
      htmlToPdf: renderHtmlToPdf
    });
  });

  ipcMain.handle('workflows-list', async () => loadWorkflows(app.getPath('userData')));
  ipcMain.handle('workflows-save', async (_event, raw: unknown) => upsertWorkflow(app.getPath('userData'), raw));
  ipcMain.handle('workflows-delete', async (_event, id: string) =>
    deleteWorkflow(app.getPath('userData'), assertNonEmptyString(id, '工作流 ID')));
  ipcMain.handle('workflow-run', async (
    _event, workflowIdOrName: string, inputPaths: string[], outputDir: string
  ) => executeWorkflow({
    userDataDir: app.getPath('userData'),
    workflowIdOrName: assertNonEmptyString(workflowIdOrName, '工作流 ID'),
    inputPaths: Array.isArray(inputPaths) ? inputPaths : [],
    outputDir: assertNonEmptyString(outputDir, '输出目录'),
    converter: ctx.converter
  }));

  ipcMain.handle('url-fetch-convert', async (
    _event, rawUrl: string, targetFormat: FileFormat
  ): Promise<{ outputPath: string; title: string; bytes: number }> => {
    assertNonEmptyString(rawUrl, '网页地址');
    const page = await fetchWebPage(rawUrl);
    const tempHtml = path.join(os.tmpdir(), `fcd-url-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
    fs.writeFileSync(tempHtml, page.html, 'utf-8');
    try {
      const titleFile = safeAttachmentName(page.title.replace(/[\\/]/g, '_')).replace(/\.html?$/i, '') || '网页归档';
      const settings = loadSettings(app.getPath('userData'));
      const datas = getAppDatasInfo();
      const outputDir = resolveOutputDirFromMode(settings.outputMode, {
        downloads: app.getPath('downloads'),
        desktop: app.getPath('desktop'),
        appDatas: datas.appDatas,
        appDatasWritable: datas.appDatasWritable,
        customOutputDir: settings.customOutputDir
      }) || app.getPath('downloads');
      const result = await ctx.converter.convert(tempHtml, {
        targetFormat,
        outputDir,
        filename: titleFile,
        conflictStrategy: settings.conflictStrategy,
        epubMeta: { title: page.title }
      });
      if (!result.success || !result.outputPath) {
        throw new Error(result.error || '网页转换失败');
      }
      return { outputPath: result.outputPath, title: page.title, bytes: page.bytes };
    } finally {
      try { fs.unlinkSync(tempHtml); } catch { /* 忽略清理失败 */ }
    }
  });
}
