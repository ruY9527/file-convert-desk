import { useState, useCallback, useEffect, useRef, ChangeEvent } from 'react';
import {
  AppSettings,
  ConversionOptions,
  ConversionProgress as Progress,
  DEFAULT_SETTINGS,
  FileFormat,
  FileInfo,
  HistoryEntry,
  SystemPaths
} from '../../types';
import { BatchResultItem, QueueStatus } from '../components/BatchResultList';
import PasswordModal from '../components/PasswordModal';
import { FORMAT_NAMES } from '../utils/file';
import { convertFileInBrowser } from '../utils/browser-converter';
import {
  UNSUPPORTED_DOC_MESSAGE,
  createBrowserFileInfo,
  defaultTargetFormat,
  isUnsupportedDoc
} from '../utils/file';

export type AppState = 'idle' | 'files-selected' | 'converting' | 'completed' | 'batch-completed' | 'error';

const DEFAULT_SYSTEM_PATHS: SystemPaths = { downloads: '下载文件夹', desktop: '桌面', userData: '' };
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

const STATUS_LABEL: Record<QueueStatus, string> = {
  pending: '等待中',
  converting: '转换中',
  success: '成功',
  error: '失败',
  cancelled: '已取消'
};

export function useConversion() {
  const [state, setState] = useState<AppState>('idle');
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [rawFiles, setRawFiles] = useState<File[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [systemPaths, setSystemPaths] = useState<SystemPaths>(DEFAULT_SYSTEM_PATHS);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<{ success: boolean; outputPath?: string; error?: string } | null>(null);
  const [queue, setQueue] = useState<BatchResultItem[]>([]);
  const [batchResults, setBatchResults] = useState<BatchResultItem[]>([]);
  const [passwordRequest, setPasswordRequest] = useState<PasswordRequest | null>(null);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [fileSettings, setFileSettings] = useState<{ targetFormat: FileFormat; outputPath?: string }[]>([]);

  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);
  const passwordRequestRef = useRef<PasswordRequest | null>(null);

  const targetFormat = settings.lastTargetFormat;

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.getSystemPaths()
      .then(paths => { if (paths) setSystemPaths(paths); })
      .catch(err => console.error('获取系统路径失败:', err));
    window.electronAPI.getSettings()
      .then(saved => { if (saved) setSettings(saved); })
      .catch(err => console.error('读取偏好设置失败:', err));
    window.electronAPI.getHistory()
      .then(entries => setHistoryEntries(entries || []))
      .catch(err => console.error('读取历史记录失败:', err));
  }, []);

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
    switch (settings.outputMode) {
      case 'same-dir': return undefined;
      case 'desktop': return systemPaths.desktop || undefined;
      case 'custom': return settings.customOutputDir || undefined;
      default: return systemPaths.downloads || undefined;
    }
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

  const appendFiles = useCallback((infos: FileInfo[], raws: File[]) => {
    if (infos.length === 0) return;
    setFiles(prev => [...prev, ...infos]);
    setRawFiles(prev => [...prev, ...raws]);
    setFileSettings(prev => [...prev, ...infos.map(file => settingFor(file.format))]);
    setState('files-selected');
    setResult(null);
  }, [settingFor]);

  const handleAddMore = useCallback(async () => {
    if (window.electronAPI) {
      try {
        const paths = await window.electronAPI.selectFiles();
        const infos: FileInfo[] = [];
        for (const filePath of paths) {
          if (isUnsupportedDoc(filePath)) {
            alert(UNSUPPORTED_DOC_MESSAGE);
            continue;
          }
          try {
            infos.push(await window.electronAPI.getFileInfo(filePath));
          } catch (error) {
            alert(error instanceof Error ? error.message : '无法读取文件信息');
          }
        }
        appendFiles(infos, []);
      } catch (error) {
        console.error('选择文件失败:', error);
      }
    } else {
      hiddenInputRef.current?.click();
    }
  }, [appendFiles]);

  const handleHiddenInputChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(event.target.files || []).filter(file => {
      const ok = !isUnsupportedDoc(file.name);
      if (!ok) alert(UNSUPPORTED_DOC_MESSAGE);
      return ok;
    });
    appendFiles(incoming.map(createBrowserFileInfo), incoming);
    event.target.value = '';
  }, [appendFiles]);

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
    if (changed > 0) notices.push(`已把 ${changed} 个文件设为 ${FORMAT_NAMES[format]}`);
    if (skipped > 0) notices.push(`${skipped} 个文件本身就是 ${FORMAT_NAMES[format]}，已跳过`);
    alert(notices.join('\n') || '没有需要修改的文件');
  }, [files]);

  const finish = useCallback((results: BatchResultItem[]) => {
    const hasCancelled = results.some(item => item.status === 'cancelled');
    setProgress({
      status: 'completed',
      progress: 100,
      message: hasCancelled ? '已取消部分转换' : '转换完成'
    });
    setBatchResults(results);
    const allSuccess = results.every(item => item.success);
    if (allSuccess && results.length === 1 && !hasCancelled) {
      setResult({ success: true, outputPath: results[0].outputPath });
      setState('completed');
    } else {
      setState('batch-completed');
    }
  }, []);

  /** 同名冲突时询问用户，确认后用 allowOverwrite 重试 */
  const convertWithConfirm = useCallback(async (filePath: string, fileOptions: ConversionOptions) => {
    let converted = await window.electronAPI!.convertFile(filePath, fileOptions);
    if (converted.code === 'OVERWRITE_CONFIRM_REQUIRED') {
      const confirmed = window.confirm(`已存在同名文件，是否覆盖？\n\n${converted.candidatePath || ''}`);
      if (confirmed) {
        converted = await window.electronAPI!.convertFile(filePath, { ...fileOptions, allowOverwrite: true });
      }
    }
    return converted;
  }, []);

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
          message: `正在转换 ${index + 1}/${results.length}: ${context.file.name}`
        });

        const startedAt = Date.now();
        try {
          let converted: { success: boolean; outputPath?: string; error?: string; code?: string };
          if (window.electronAPI) {
            const options: ConversionOptions = {
              targetFormat: context.targetFormat,
              outputDir: context.outputPath ? undefined : resolveOutputDir(),
              outputPath: context.outputPath || undefined,
              conflictStrategy: settings.conflictStrategy,
              pageSize: settings.pageSize,
              margins: settings.margins,
              pdfTheme: settings.pdfTheme
            };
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
                  error: '已取消输入密码'
                };
              }
            }
          } else {
            if (!context.raw) {
              throw new Error('浏览器端无法读取此文件，请在桌面应用中重试');
            }
            const output = await convertFileInBrowser(context.raw, context.targetFormat);
            const fileName = `${context.file.name.replace(/\.[^/.]+$/, '')}.${output.extension}`;
            const downloadUrl = URL.createObjectURL(output.blob);
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);
            if (output.notice) alert(output.notice);
            converted = { success: true };
          }

          if (results[index].status !== 'cancelled') {
            results[index] = {
              ...results[index],
              status: converted.success ? 'success' : 'error',
              success: converted.success,
              outputPath: converted.outputPath,
              error: converted.error,
              duration: Date.now() - startedAt
            };
          }
        } catch (error) {
          results[index] = {
            ...results[index],
            status: 'error',
            success: false,
            error: error instanceof Error ? error.message : '转换失败',
            duration: Date.now() - startedAt
          };
        }

        completedCount += 1;
        setProgress({
          status: 'converting',
          progress: Math.round((completedCount / results.length) * 100),
          message: `已完成 ${completedCount}/${results.length}`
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
            createdAt: new Date().toISOString()
          });
        } catch (err) {
          console.error('记录历史失败:', err);
        }
      }
      await refreshHistory();
    }

    finish(finalResults);
  }, [resolveOutputDir, settings, convertWithConfirm, requestPassword, refreshHistory, finish]);

  const handleConvert = useCallback(async () => {
    if (files.length === 0) return;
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

    setState('converting');
    setResult(null);
    setBatchResults([]);
    setQueue(items);
    setProgress({ status: 'reading', progress: 0, message: '准备开始...' });
    await runQueue(items, contexts);
  }, [files, rawFiles, fileSettings, targetFormat, runQueue, updateSettings]);

  const handleCancel = useCallback(() => {
    if (!cancelRef.current) {
      cancelRef.current = true;
      handlePasswordCancel();
      setProgress({ status: 'error', progress: 0, message: '正在停止，请稍候…' });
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
    setProgress({ status: 'reading', progress: 0, message: '准备重试...' });
    await runQueue(retryItems, retryContexts, queue);
  }, [queue, files, rawFiles, fileSettings, runQueue]);

  const handleOpenFile = useCallback((outputPath?: string) => {
    const target = outputPath || result?.outputPath;
    if (!target) {
      alert('文件已由浏览器下载，请在下载记录中查看。');
      return;
    }
    if (window.electronAPI) window.electronAPI.openFile(target);
  }, [result]);

  const handleOpenFolder = useCallback((outputPath?: string) => {
    const target = outputPath || result?.outputPath;
    if (!target) {
      alert('文件已由浏览器下载，请在下载记录中查看。');
      return;
    }
    if (window.electronAPI) window.electronAPI.showItemInFolder(target);
  }, [result]);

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
      setProgress({ status: 'reading', progress: 0, message: '准备重新转换...' });
      await runQueue([item], [context]);
    } catch (err) {
      alert(err instanceof Error ? err.message : '找不到原文件，无法重新转换');
    }
  }, [runQueue]);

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
    historyEntries,
    hiddenInputRef,
    handleFilesSelected,
    handleAddMore,
    handleHiddenInputChange,
    handleRemoveFile,
    handleFileFormatChange,
    handleFileOutputPathChange,
    handleBulkFormatChange,
    handleConvert,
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
    STATUS_LABEL
  };
}
