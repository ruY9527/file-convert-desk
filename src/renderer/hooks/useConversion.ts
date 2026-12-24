import { useState, useCallback, useEffect, useRef, ChangeEvent } from 'react';
import type { DuplicateCheckResult } from '../../main/duplicate-check';
import {
  AppSettings,
  ConversionOptions,
  ConversionPreset,
  ConversionReport,
  ConversionProgress as Progress,
  DEFAULT_SETTINGS,
  FileFormat,
  FileInfo,
  HistoryEntry,
  SystemPaths
} from '../../types';
import { translate } from '../../i18n';
import { resolveOutputDirFromMode } from '../../converter/output-path';
import { BatchResultItem, QueueStatus } from '../components/BatchResultList';
import { useToast } from '../components/ToastProvider';
import { useDialogs } from '../components/DialogProvider';
import { FORMAT_NAMES, getCapabilityOutputFormats, setCapabilityTable } from '../utils/file';
import { convertFileInBrowser } from '../utils/browser-converter';
import {
  createBrowserFileInfo,
  defaultTargetFormat,
  isUnsupportedDoc
} from '../utils/file';

export type AppState = 'idle' | 'files-selected' | 'converting' | 'completed' | 'batch-completed' | 'error';

const DEFAULT_SYSTEM_PATHS: SystemPaths = {
  downloads: '下载文件夹',
  desktop: '桌面',
  userData: '',
  appDatas: '',
  appDatasWritable: true
};
const CONCURRENCY = 2;

interface QueueContext {
  file: FileInfo;
  raw?: File;
  targetFormat: FileFormat;
  outputPath?: string;
}

interface PasswordRequest {
  fileName: string;
  error?: string;
  resolve: (password: string | null) => void;
}

interface AiDiffRequest {
  before: string;
  after: string;
  outputPath: string;
  resolve: (accepted: boolean) => void;
}

/** v3.2：转换提交前重复检测弹窗所需上下文 */
export interface DuplicatePending {
  checks: DuplicateCheckResult[];
  items: BatchResultItem[];
  contexts: QueueContext[];
}

const AI_TEXT_EXTENSIONS = ['.md', '.markdown', '.txt', '.html', '.htm', '.csv'];

const STATUS_LABEL: Record<QueueStatus, string> = {
  pending: '等待中',
  converting: '转换中',
  success: '成功',
  error: '失败',
  cancelled: '已取消'
};
void STATUS_LABEL;

export function useConversion() {
  const { toast } = useToast();
  const { confirm: confirmDialog } = useDialogs();
  const [state, setState] = useState<AppState>('idle');
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [rawFiles, setRawFiles] = useState<File[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [systemPaths, setSystemPaths] = useState<SystemPaths>(DEFAULT_SYSTEM_PATHS);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<{ success: boolean; outputPath?: string; error?: string; report?: ConversionReport } | null>(null);
  const [queue, setQueue] = useState<BatchResultItem[]>([]);
  const [batchResults, setBatchResults] = useState<BatchResultItem[]>([]);
  const [passwordRequest, setPasswordRequest] = useState<PasswordRequest | null>(null);
  const [aiDiffRequest, setAiDiffRequest] = useState<AiDiffRequest | null>(null);
  const [duplicatePending, setDuplicatePending] = useState<DuplicatePending | null>(null);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [fileSettings, setFileSettings] = useState<{ targetFormat: FileFormat; outputPath?: string }[]>([]);
  const [outputFormats, setOutputFormats] = useState<FileFormat[]>(getCapabilityOutputFormats());
  const [presets, setPresets] = useState<ConversionPreset[]>([]);

  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);
  const convertingRef = useRef(false);
  const passwordRequestRef = useRef<PasswordRequest | null>(null);
  const aiDiffRequestRef = useRef<AiDiffRequest | null>(null);

  const targetFormat = settings.lastTargetFormat;

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.getCapabilities()
      .then(caps => {
        setCapabilityTable(caps.capabilityTable || {});
        setOutputFormats(getCapabilityOutputFormats());
      })
      .catch(err => console.error('获取转换能力表失败:', err));
    window.electronAPI.getSystemPaths()
      .then(paths => { if (paths) setSystemPaths(paths); })
      .catch(err => console.error('获取系统路径失败:', err));
    window.electronAPI.getSettings()
      .then(saved => { if (saved) setSettings(saved); })
      .catch(err => console.error('读取偏好设置失败:', err));
    window.electronAPI.getHistory()
      .then(entries => setHistoryEntries(entries || []))
      .catch(err => console.error('读取历史记录失败:', err));
    window.electronAPI.getPresets()
      .then(list => setPresets(list || []))
      .catch(err => console.error('读取预设失败:', err));
    window.electronAPI.onHistoryUpdated(() => {
      window.electronAPI?.getHistory()
        .then(entries => setHistoryEntries(entries || []))
        .catch(() => {});
    });
    return () => {
      window.electronAPI?.removeHistoryUpdatedListener();
    };
  }, []);

  const t = useCallback((key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
    translate(settings.locale, key, params), [settings.locale]);

  const refreshHistory = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      setHistoryEntries(await window.electronAPI.getHistory());
    } catch (err) {
      console.error('刷新历史记录失败:', err);
    }
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings(prev => ({ ...prev, ...patch }));
    if (window.electronAPI) {
      window.electronAPI.updateSettings(patch).catch(err => console.error('保存偏好设置失败:', err));
    }
  }, []);

  const resolveOutputDir = useCallback((): string | undefined => {
    if (!window.electronAPI) return undefined;
    return resolveOutputDirFromMode(settings.outputMode, {
      downloads: systemPaths.downloads,
      desktop: systemPaths.desktop,
      appDatas: systemPaths.appDatas,
      appDatasWritable: systemPaths.appDatasWritable,
      customOutputDir: settings.customOutputDir
    });
  }, [settings.outputMode, settings.customOutputDir, systemPaths]);

  const settingFor = useCallback((format: FileFormat) => ({
    targetFormat: defaultTargetFormat(format, settings.lastTargetFormat)
  }), [settings.lastTargetFormat]);

  const handleFilesSelected = useCallback((selectedFiles: FileInfo[], incoming?: File[]) => {
    setFiles(selectedFiles);
    setRawFiles(incoming || []);
    setFileSettings(selectedFiles.map(file => settingFor(file.format)));
    setState('files-selected');
    setResult(null);
    setQueue([]);
  }, [settingFor]);

  const appendFiles = useCallback((infos: FileInfo[], raws: File[], forcedFormat?: FileFormat) => {
    if (infos.length === 0) return;
    setFiles(prev => [...prev, ...infos]);
    setRawFiles(prev => [...prev, ...raws]);
    setFileSettings(prev => [...prev, ...infos.map(file => ({
      targetFormat: forcedFormat || defaultTargetFormat(file.format, settings.lastTargetFormat)
    }))]);
    setState('files-selected');
    setResult(null);
  }, [settings.lastTargetFormat]);

  const handleAddMore = useCallback(async () => {
    if (window.electronAPI) {
      try {
        const paths = await window.electronAPI.selectFiles();
        const infos: FileInfo[] = [];
        for (const filePath of paths) {
          if (isUnsupportedDoc(filePath)) {
            toast(t('errUnsupportedDoc'), 'warning');
            continue;
          }
          try {
            infos.push(await window.electronAPI.getFileInfo(filePath));
          } catch (error) {
            toast(error instanceof Error ? error.message : t('errNotFound'), 'error');
          }
        }
        appendFiles(infos, []);
      } catch (error) {
        console.error('选择文件失败:', error);
      }
    } else {
      hiddenInputRef.current?.click();
    }
  }, [appendFiles, t, toast]);

  const handleHiddenInputChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(event.target.files || []).filter(file => {
      const ok = !isUnsupportedDoc(file.name);
      if (!ok) toast(t('errUnsupportedDoc'), 'warning');
      return ok;
    });
    appendFiles(incoming.map(createBrowserFileInfo), incoming);
    event.target.value = '';
  }, [appendFiles, t, toast]);

  const handleRemoveFile = useCallback((index: number) => {
    setFiles(prev => {
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) setState('idle');
      return next;
    });
    setRawFiles(prev => prev.filter((_, i) => i !== index));
    setFileSettings(prev => prev.filter((_, i) => i !== index));
  }, []);

  const handleFileFormatChange = useCallback((index: number, format: FileFormat) => {
    setFileSettings(prev => {
      const next = [...prev];
      next[index] = { ...next[index], targetFormat: format };
      return next;
    });
  }, []);

  const handleFileOutputPathChange = useCallback((index: number, outputPath: string) => {
    setFileSettings(prev => {
      const next = [...prev];
      next[index] = { ...next[index], outputPath: outputPath || undefined };
      return next;
    });
  }, []);

  /** 一键统一目标格式：与源格式相同的文件自动跳过 */
  const handleBulkFormatChange = useCallback((format: FileFormat) => {
    if (files.length === 0) return;
    const skipped = files.filter(file => file.format === format).length;
    const changed = files.length - skipped;
    setFileSettings(prev => prev.map((setting, index) =>
      files[index]?.format === format ? setting : { ...setting, targetFormat: format }
    ));
    const notices: string[] = [];
    if (changed > 0) notices.push(t('noticeBulkChanged', { count: changed, format: FORMAT_NAMES[format] }));
    if (skipped > 0) notices.push(t('noticeBulkSkipped', { count: skipped, format: FORMAT_NAMES[format] }));
    toast(notices.join('\n') || t('bulkSkipHint'), 'info');
  }, [files, t, toast]);

  const finish = useCallback((results: BatchResultItem[]) => {
    const hasCancelled = results.some(item => item.status === 'cancelled');
    setProgress({
      status: 'completed',
      progress: 100,
      message: hasCancelled ? t('batchStopped') : t('successDone')
    });
    setBatchResults(results);
    const allSuccess = results.every(item => item.success);
    if (allSuccess && results.length === 1 && !hasCancelled) {
      setResult({ success: true, outputPath: results[0].outputPath, report: results[0].report });
      setState('completed');
    } else {
      setState('batch-completed');
    }
  }, [t]);

  /** 同名冲突时询问用户，确认后用 allowOverwrite 重试 */
  const convertWithConfirm = useCallback(async (filePath: string, fileOptions: ConversionOptions) => {
    let converted = await window.electronAPI!.convertFile(filePath, fileOptions);
    if (converted.code === 'OVERWRITE_CONFIRM_REQUIRED') {
      const confirmed = await confirmDialog(`${t('dialogConfirmOverwrite')}\n\n${converted.candidatePath || ''}`, {
        title: t('confirmTitle')
      });
      if (confirmed) {
        converted = await window.electronAPI!.convertFile(filePath, { ...fileOptions, allowOverwrite: true });
      }
    }
    return converted;
  }, [t, confirmDialog]);

  /** 向用户询问密码；密码仅通过 Promise 在内存中传递 */
  const requestPassword = useCallback((fileName: string, error?: string) => new Promise<string | null>((resolve) => {
    const previous = passwordRequestRef.current;
    if (previous) previous.resolve(null);
    const request: PasswordRequest = { fileName, error, resolve };
    passwordRequestRef.current = request;
    setPasswordRequest(request);
  }), []);

  const handlePasswordSubmit = useCallback((password: string) => {
    const request = passwordRequestRef.current;
    passwordRequestRef.current = null;
    setPasswordRequest(null);
    request?.resolve(password);
  }, []);

  const handlePasswordCancel = useCallback(() => {
    const request = passwordRequestRef.current;
    passwordRequestRef.current = null;
    setPasswordRequest(null);
    request?.resolve(null);
  }, []);

  /** 请求用户对比 AI 结果；只有点击「应用修改」才写回文件 */
  const requestAiDiff = useCallback((before: string, after: string, outputPath: string) =>
    new Promise<boolean>((resolve) => {
      const previous = aiDiffRequestRef.current;
      if (previous) previous.resolve(false);
      const request: AiDiffRequest = { before, after, outputPath, resolve };
      aiDiffRequestRef.current = request;
      setAiDiffRequest(request);
    }), []);

  const handleAiDiffApply = useCallback(() => {
    const request = aiDiffRequestRef.current;
    aiDiffRequestRef.current = null;
    setAiDiffRequest(null);
    request?.resolve(true);
  }, []);

  const handleAiDiffKeep = useCallback(() => {
    const request = aiDiffRequestRef.current;
    aiDiffRequestRef.current = null;
    setAiDiffRequest(null);
    request?.resolve(false);
  }, []);

  /** 可选 AI 后处理：默认关闭零请求；结果必须经 Diff 确认后才写回 */
  const runAiPostProcess = useCallback(async (outputPath: string) => {
    if (!window.electronAPI || !settings.aiConfig.enabled || settings.aiConfig.tasks.length === 0) return;
    const ext = outputPath.slice(outputPath.lastIndexOf('.')).toLowerCase();
    if (!AI_TEXT_EXTENSIONS.includes(ext)) return;
    try {
      const diff = await window.electronAPI.aiRunTask(outputPath, settings.aiConfig.tasks[0]);
      if (!diff || diff.after === diff.before) return;
      const accepted = await requestAiDiff(diff.before, diff.after, diff.outputPath);
      if (accepted) {
        await window.electronAPI.aiApplyResult(diff.outputPath, diff.after);
      }
    } catch (error) {
      console.error('AI 后处理失败:', error);
    }
  }, [settings.aiConfig, requestAiDiff]);

  /** v3.2：统一构造转换选项，供实际转换与重复检测共用，确保 dedupKey 一致 */
  const buildConversionOptions = useCallback((context: QueueContext, index: number): ConversionOptions => ({
    targetFormat: context.targetFormat,
    outputDir: context.outputPath ? undefined : resolveOutputDir(),
    outputPath: context.outputPath || undefined,
    conflictStrategy: settings.conflictStrategy,
    pageSize: settings.pageSize,
    margins: settings.margins,
    pdfTheme: settings.pdfTheme,
    pageOrientation: settings.defaultOrientation,
    filenameTemplate: settings.filenameTemplate || undefined,
    fileIndex: index + 1,
    relativeDir: context.file.relativeDir,
    folderOutputMode: settings.folderOutputMode,
    pdfHeaderFooter: settings.pdfHeaderFooter,
    customCss: settings.customCss || undefined,
    docxStyle: settings.docxStyle
  }), [resolveOutputDir, settings]);

  /** 并发执行队列（默认 2），逐项更新状态；取消后未开始项标记为已取消 */
  const runQueue = useCallback(async (
    items: BatchResultItem[],
    contexts: QueueContext[],
    mergeWith?: BatchResultItem[]
  ) => {
    cancelRef.current = false;
    const results = [...items];
    let nextIndex = 0;
    let completedCount = 0;
    const publish = () => setQueue([...results]);

    const worker = async () => {
      while (!cancelRef.current) {
        const index = nextIndex++;
        if (index >= results.length) break;

        const context = contexts[index];
        if (!context) continue;

        if (cancelRef.current) {
          results[index] = { ...results[index], status: 'cancelled' };
          publish();
          continue;
        }

        results[index] = { ...results[index], status: 'converting' };
        publish();
        setProgress({
          status: 'converting',
          progress: Math.round((completedCount / results.length) * 100),
          message: `${t('statusConverting')} ${index + 1}/${results.length}: ${context.file.name}`
        });

        const startedAt = Date.now();
        try {
          let converted: { success: boolean; outputPath?: string; error?: string; code?: string; report?: ConversionReport };
          if (window.electronAPI) {
            const options = buildConversionOptions(context, index);
            converted = await convertWithConfirm(context.file.path, options);

            if (converted.code === 'PASSWORD_REQUIRED' || converted.code === 'PASSWORD_INCORRECT') {
              let promptError = converted.error;
              let gaveUp = false;
              for (;;) {
                const password = await requestPassword(context.file.name, promptError);
                if (!password) {
                  gaveUp = true;
                  break;
                }
                converted = await convertWithConfirm(context.file.path, { ...options, password });
                if (converted.code !== 'PASSWORD_INCORRECT') break;
                promptError = converted.error;
              }
              if (gaveUp) {
                results[index] = {
                  ...results[index],
                  status: 'cancelled',
                  success: false,
                  error: t('cancelPassword')
                };
              }
            }
          } else {
            if (!context.raw) {
              throw new Error(t('errBrowserPreview'));
            }
            const output = await convertFileInBrowser(context.raw, context.targetFormat, settings.locale);
            const fileName = `${context.file.name.replace(/\.[^/.]+$/, '')}.${output.extension}`;
            const downloadUrl = URL.createObjectURL(output.blob);
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);
            if (output.notice) toast(output.notice, 'warning');
            converted = { success: true };
          }

          if (results[index].status !== 'cancelled') {
            results[index] = {
              ...results[index],
              status: converted.success ? 'success' : 'error',
              success: converted.success,
              outputPath: converted.outputPath,
              error: converted.error,
              duration: Date.now() - startedAt,
              report: converted.report
            };
            if (converted.success && converted.outputPath) {
              await runAiPostProcess(converted.outputPath);
            }
          }
        } catch (error) {
          results[index] = {
            ...results[index],
            status: 'error',
            success: false,
            error: error instanceof Error ? error.message : t('statusError'),
            duration: Date.now() - startedAt
          };
        }

        completedCount += 1;
        setProgress({
          status: 'converting',
          progress: Math.round((completedCount / results.length) * 100),
          message: `${t('successDone')} ${completedCount}/${results.length}`
        });
        publish();
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, results.length) }, worker));

    results.forEach((item, index) => {
      if (item.status === 'pending') results[index] = { ...item, status: 'cancelled' };
    });
    publish();

    const finalResults = mergeWith
      ? mergeWith.map(previous => results.find(item => item.id === previous.id) || previous)
      : [...results];

    if (window.electronAPI) {
      for (let i = 0; i < results.length; i += 1) {
        const item = results[i];
        const context = contexts[i];
        if (!context || item.status === 'pending' || item.status === 'cancelled') continue;
        try {
          await window.electronAPI.addHistory({
            id: `${Date.now()}-${item.id || i}-${Math.random().toString(36).slice(2, 8)}`,
            sourcePath: context.file.path,
            sourceName: context.file.name,
            sourceFormat: context.file.format,
            targetFormat: context.targetFormat,
            outputPath: item.outputPath,
            status: item.success ? 'success' : 'error',
            error: item.error,
            duration: item.duration,
            createdAt: new Date().toISOString(),
            sourceMtimeMs: context.file.mtimeMs,
            sourceSize: context.file.size
          });
        } catch (err) {
          console.error('记录历史失败:', err);
        }
      }
      await refreshHistory();
    }

    // 轻量串联后处理：合并为单个 PDF / 打包 ZIP / 完成后打开目录
    if (window.electronAPI) {
      const succeeded = finalResults
        .filter(item => item.success && item.outputPath)
        .map(item => item.outputPath as string);
      if (succeeded.length >= 2) {
        try {
          if (settings.mergeOutputToSinglePdf && succeeded.every(p => p.toLowerCase().endsWith('.pdf'))) {
            const merged = await window.electronAPI.postprocessMergePdfs(succeeded);
            succeeded.unshift(merged);
          }
          if (settings.zipOutputs) {
            const dir = resolveOutputDir() || succeeded[0].split(/[\\/]/).slice(0, -1).join('/');
            const zipPath = `${dir.replace(/[\\/]$/, '')}/batch-${Date.now()}.zip`;
            const zip = await window.electronAPI.postprocessZip(succeeded, zipPath);
            succeeded.unshift(zip);
          }
        } catch (err) {
          console.error('后处理失败:', err);
        }
      }
      if (settings.openOutputDirAfterDone && succeeded.length > 0) {
        window.electronAPI.showItemInFolder(succeeded[0]);
      }
    }

    finish(finalResults);
  }, [buildConversionOptions, settings, convertWithConfirm, requestPassword, runAiPostProcess, refreshHistory, finish, t]);

  /** v3.2：真正启动转换（供前置重复检测通过后调用） */
  const startConvert = useCallback(async (
    items: BatchResultItem[], contexts: QueueContext[]
  ) => {
    convertingRef.current = true;
    setState('converting');
    setResult(null);
    setBatchResults([]);
    setQueue(items);
    setProgress({ status: 'reading', progress: 0, message: t('statusPending') });
    try {
      await runQueue(items, contexts);
    } finally {
      convertingRef.current = false;
    }
  }, [runQueue, t]);

  const handleConvert = useCallback(async () => {
    if (files.length === 0 || convertingRef.current) return;
    updateSettings({ lastTargetFormat: targetFormat });

    const items: BatchResultItem[] = files.map((file, index) => ({
      id: file.id,
      fileName: file.name,
      success: false,
      status: 'pending' as QueueStatus,
      sourcePath: file.path,
      targetFormat: (fileSettings[index] || { targetFormat }).targetFormat
    }));
    const contexts: QueueContext[] = files.map((file, index) => ({
      file,
      raw: window.electronAPI ? undefined : rawFiles[index],
      targetFormat: (fileSettings[index] || { targetFormat }).targetFormat,
      outputPath: (fileSettings[index] || {}).outputPath
    }));

    // v3.2：提交前批量重复检测（进行中强提醒始终保留，近期已完成软提醒受设置开关控制）
    if (window.electronAPI) {
      try {
        const checks = await window.electronAPI.jobsCheckDuplicates(
          contexts.map((context, index) => ({
            inputPath: context.file.path,
            targetFormat: context.targetFormat,
            options: buildConversionOptions(context, index)
          }))
        );
        const warnCompleted = settings.warnDuplicateCompleted !== false;
        const relevant = checks.filter(check =>
          check.status === 'active' || (warnCompleted && check.status === 'recent-completed')
        );
        if (relevant.length > 0) {
          setDuplicatePending({ checks: relevant, items, contexts });
          return;
        }
      } catch (err) {
        console.error('重复检测失败，按正常流程提交:', err);
      }
    }

    await startConvert(items, contexts);
  }, [files, rawFiles, fileSettings, targetFormat, buildConversionOptions, settings.warnDuplicateCompleted, startConvert, updateSettings]);

  /** v3.2：处理重复弹窗选择（跳过重复项 / 全部强制转换） */
  const resolveDuplicate = useCallback((
    action: 'skip' | 'force',
    dontWarnCompleted: boolean
  ) => {
    const pending = duplicatePending;
    setDuplicatePending(null);
    if (!pending) return;
    if (dontWarnCompleted) updateSettings({ warnDuplicateCompleted: false });
    if (action === 'force') {
      void startConvert(pending.items, pending.contexts);
      return;
    }
    const duplicatePaths = new Set(pending.checks.map(check => check.inputPath));
    const keptItems = pending.items.filter(item => !item.sourcePath || !duplicatePaths.has(item.sourcePath));
    const keptContexts = pending.contexts.filter(ctx => !duplicatePaths.has(ctx.file.path));
    if (keptItems.length === 0) {
      toast(t('dupAllSkipped'), 'info');
      return;
    }
    void startConvert(keptItems, keptContexts);
  }, [duplicatePending, updateSettings, startConvert, toast, t]);

  const closeDuplicate = useCallback(() => setDuplicatePending(null), []);

  const handleCancel = useCallback(() => {
    if (!cancelRef.current) {
      cancelRef.current = true;
      handlePasswordCancel();
      setProgress({ status: 'error', progress: 0, message: t('statusCancelled') });
    }
  }, [handlePasswordCancel]);

  /** 失败项一键重试，保留已成功的结果 */
  const handleRetryFailed = useCallback(async () => {
    const failed = queue.filter(item => item.status === 'error');
    if (failed.length === 0) return;

    const indices = failed
      .map(item => files.findIndex(file => file.id === item.id))
      .filter(index => index >= 0);
    if (indices.length === 0) return;

    const retryItems: BatchResultItem[] = indices.map((fileIndex, i) => ({
      ...failed[i],
      success: false,
      status: 'pending',
      error: undefined
    }));
    const retryContexts: QueueContext[] = indices.map(fileIndex => ({
      file: files[fileIndex],
      raw: window.electronAPI ? undefined : rawFiles[fileIndex],
      targetFormat: (fileSettings[fileIndex] || { targetFormat }).targetFormat,
      outputPath: (fileSettings[fileIndex] || {}).outputPath
    }));

    setState('converting');
    setQueue(prev => prev.map(item => item.status === 'error' ? { ...item, status: 'pending' } : item));
    setProgress({ status: 'reading', progress: 0, message: t('retryFailed') });
    await runQueue(retryItems, retryContexts, queue);
  }, [queue, files, rawFiles, fileSettings, runQueue]);

  const handleOpenFile = useCallback((outputPath?: string) => {
    const target = outputPath || result?.outputPath;
    if (!target) {
      toast(t('browserDownloadHint'), 'info');
      return;
    }
    if (window.electronAPI) window.electronAPI.openFile(target);
  }, [result, t, toast]);

  const handleOpenFolder = useCallback((outputPath?: string) => {
    const target = outputPath || result?.outputPath;
    if (!target) {
      toast(t('browserDownloadHint'), 'info');
      return;
    }
    if (window.electronAPI) window.electronAPI.showItemInFolder(target);
  }, [result, t, toast]);

  const handleRemoveHistory = useCallback(async (id: string) => {
    if (!window.electronAPI) return;
    await window.electronAPI.removeHistory(id);
    await refreshHistory();
  }, [refreshHistory]);

  const handleClearHistory = useCallback(async () => {
    if (!window.electronAPI) return;
    await window.electronAPI.clearHistory();
    await refreshHistory();
  }, [refreshHistory]);

  /** 从历史记录一键重转：重新加载源文件并直接进入转换队列 */
  const handleRetransform = useCallback(async (entry: HistoryEntry) => {
    if (!window.electronAPI) return;
    try {
      const info = await window.electronAPI.getFileInfo(entry.sourcePath);
      const item: BatchResultItem = {
        id: info.id,
        fileName: info.name,
        success: false,
        status: 'pending',
        sourcePath: info.path,
        targetFormat: entry.targetFormat
      };
      const context: QueueContext = { file: info, targetFormat: entry.targetFormat };
      setFiles([info]);
      setRawFiles([]);
      setFileSettings([{ targetFormat: entry.targetFormat }]);
      setState('converting');
      setResult(null);
      setQueue([item]);
      setProgress({ status: 'reading', progress: 0, message: t('historyRetransform') });
      await runQueue([item], [context]);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('errNotFound'), 'error');
    }
  }, [runQueue, t, toast]);

  const handleReset = useCallback(() => {
    setState('idle');
    setFiles([]);
    setRawFiles([]);
    setProgress(null);
    setResult(null);
    setQueue([]);
    setBatchResults([]);
    setFileSettings([]);
  }, []);

  const refreshPresets = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      setPresets(await window.electronAPI.getPresets());
    } catch (err) {
      console.error('刷新预设失败:', err);
    }
  }, []);

  const handleApplyPreset = useCallback((preset: ConversionPreset) => {
    updateSettings({
      lastTargetFormat: preset.targetFormat,
      ...Object.fromEntries(
        Object.entries(preset.options).filter(([key]) => key in DEFAULT_SETTINGS)
      )
    });
    setFileSettings(prev => prev.map(setting => ({ ...setting, targetFormat: preset.targetFormat })));
  }, [updateSettings]);

  const handleSavePreset = useCallback(async (name: string) => {
    if (!window.electronAPI) return;
    try {
      await window.electronAPI.savePreset({
        name,
        targetFormat: targetFormat,
        options: {
          pageSize: settings.pageSize,
          pageOrientation: settings.defaultOrientation,
          margins: settings.margins,
          pdfTheme: settings.pdfTheme,
          conflictStrategy: settings.conflictStrategy,
          imageExportMode: settings.imageExportMode
        }
      });
      await refreshPresets();
      toast(t('presetSaved'), 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : t('statusError'), 'error');
    }
  }, [targetFormat, settings, refreshPresets, t, toast]);

  const handleRenamePreset = useCallback(async (id: string, name: string) => {
    if (!window.electronAPI) return;
    try {
      await window.electronAPI.renamePreset(id, name);
      await refreshPresets();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('statusError'), 'error');
    }
  }, [refreshPresets, t, toast]);

  const handleDeletePreset = useCallback(async (id: string) => {
    if (!window.electronAPI) return;
    try {
      await window.electronAPI.deletePreset(id);
      await refreshPresets();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('statusError'), 'error');
    }
  }, [refreshPresets, t, toast]);

  const handleExportPresets = useCallback(async () => {
    if (!window.electronAPI) return;
    await window.electronAPI.exportPresets();
  }, []);

  const handleImportPresets = useCallback(async () => {
    if (!window.electronAPI) return;
    const imported = await window.electronAPI.importPresets();
    if (!imported) return;
    await refreshPresets();
    const notices = [t('presetImported', { count: imported.imported.length })];
    if (imported.invalid > 0) notices.push(t('presetInvalid', { count: imported.invalid }));
    toast(notices.join('\n'), 'info');
  }, [refreshPresets, t, toast]);

  return {
    state,
    files,
    fileSettings,
    settings,
    systemPaths,
    updateSettings,
    progress,
    result,
    queue,
    batchResults,
    passwordRequest,
    aiDiffRequest,
    handleAiDiffApply,
    handleAiDiffKeep,
    historyEntries,
    setHistoryEntries,
    outputFormats,
    presets,
    hiddenInputRef,
    handleFilesSelected,
    handleAppendFiles: appendFiles,
    handleAddMore,
    handleHiddenInputChange,
    handleRemoveFile,
    handleFileFormatChange,
    handleFileOutputPathChange,
    handleBulkFormatChange,
    handleConvert,
    duplicatePending,
    resolveDuplicate,
    closeDuplicate,
    handleCancel,
    handleRetryFailed,
    handlePasswordSubmit,
    handlePasswordCancel,
    handleRemoveHistory,
    handleClearHistory,
    handleRetransform,
    handleOpenFile,
    handleOpenFolder,
    handleReset,
    handleApplyPreset,
    handleSavePreset,
    handleRenamePreset,
    handleDeletePreset,
    handleExportPresets,
    handleImportPresets,
    STATUS_LABEL
  };
}
