import { useState, useCallback, useEffect, useRef, ChangeEvent } from 'react';
import { FileFormat, FileInfo, ConversionOptions, ConversionProgress as Progress } from '../../types';
import { BatchResultItem } from '../components/BatchResultList';
import { convertFileInBrowser } from '../utils/browser-converter';
import {
  UNSUPPORTED_DOC_MESSAGE,
  createBrowserFileInfo,
  defaultTargetFormat,
  isUnsupportedDoc
} from '../utils/file';

export type AppState = 'idle' | 'files-selected' | 'converting' | 'completed' | 'batch-completed' | 'error';

export function useConversion() {
  const [state, setState] = useState<AppState>('idle');
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [rawFiles, setRawFiles] = useState<File[]>([]);
  const [targetFormat, setTargetFormat] = useState<FileFormat>('docx');
  const [options, setOptions] = useState<ConversionOptions>({
    targetFormat: 'docx',
    pageSize: 'A4',
    margins: 'normal'
  });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<{ success: boolean; outputPath?: string; error?: string } | null>(null);
  const [batchResults, setBatchResults] = useState<BatchResultItem[]>([]);
  const [defaultOutputDir, setDefaultOutputDir] = useState<string>('Downloads');
  const [fileSettings, setFileSettings] = useState<{ targetFormat: FileFormat; outputPath?: string }[]>([]);

  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const currentIndexRef = useRef(0);

  useEffect(() => {
    if (window.electronAPI) {
      window.electronAPI.getDefaultOutputDir()
        .then(dir => { if (dir) setDefaultOutputDir(dir); })
        .catch(err => console.error('获取默认下载目录失败:', err));
    }
  }, []);

  const settingFor = useCallback((format: FileFormat) => ({
    targetFormat: defaultTargetFormat(format, targetFormat)
  }), [targetFormat]);

  const handleFilesSelected = useCallback((selectedFiles: FileInfo[], incoming?: File[]) => {
    setFiles(selectedFiles);
    setRawFiles(incoming || []);
    setFileSettings(selectedFiles.map(file => settingFor(file.format)));
    setState('files-selected');
    setResult(null);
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

  /** 将单文件内部进度映射为 0-100 的全局进度 */
  const mapProgress = useCallback((index: number, value: Progress, total: number): Progress => ({
    ...value,
    progress: Math.min(100, Math.round(((index + value.progress / 100) / total) * 100))
  }), []);

  const finish = useCallback((results: BatchResultItem[]) => {
    setProgress({ status: 'completed', progress: 100, message: '转换完成' });
    setBatchResults(results);
    const allSuccess = results.every(item => item.success);
    if (allSuccess && results.length === 1) {
      setResult({ success: true, outputPath: results[0].outputPath });
      setState('completed');
    } else {
      // 多文件（无论全部成功还是部分失败）统一进入批量视图，展示完整列表
      setState('batch-completed');
    }
  }, []);

  const handleConvert = useCallback(async () => {
    if (files.length === 0) return;
    const total = files.length;

    setState('converting');
    setBatchResults([]);
    setProgress({ status: 'reading', progress: 0, message: '准备开始...' });

    if (window.electronAPI) {
      try {
        window.electronAPI.onConversionProgress((value: Progress) => {
          setProgress(mapProgress(currentIndexRef.current, value, total));
        });

        const results: BatchResultItem[] = [];
        for (let i = 0; i < total; i += 1) {
          const file = files[i];
          const settings = fileSettings[i] || { targetFormat };
          currentIndexRef.current = i;
          setProgress({ status: 'converting', progress: Math.round((i / total) * 100), message: `正在转换 ${i + 1}/${total}: ${file.name}` });

          try {
            const fileOptions: ConversionOptions = {
              ...options,
              targetFormat: settings.targetFormat,
              outputDir: settings.outputPath ? undefined : defaultOutputDir,
              outputPath: settings.outputPath || undefined
            };
            const converted = await window.electronAPI.convertFile(file.path, fileOptions);
            results.push({
              id: file.id,
              fileName: file.name,
              success: converted.success,
              outputPath: converted.outputPath,
              error: converted.error
            });
          } catch (error) {
            results.push({
              id: file.id,
              fileName: file.name,
              success: false,
              error: error instanceof Error ? error.message : '转换失败'
            });
          }
        }
        finish(results);
      } catch (error) {
        setState('error');
        setResult({ success: false, error: error instanceof Error ? error.message : '转换失败' });
      } finally {
        window.electronAPI.removeConversionProgressListener();
      }
      return;
    }

    if (rawFiles.length === 0) {
      setState('error');
      setResult({ success: false, error: '未找到文件' });
      return;
    }

    const results: BatchResultItem[] = [];
    const notices: string[] = [];
    for (let i = 0; i < total; i += 1) {
      const file = rawFiles[i];
      const fileInfo = files[i];
      const settings = fileSettings[i] || { targetFormat };
      setProgress({ status: 'converting', progress: Math.round((i / total) * 100), message: `正在转换 ${i + 1}/${total}: ${fileInfo.name}` });

      try {
        const converted = await convertFileInBrowser(file, settings.targetFormat);
        const outputFileName = `${fileInfo.name.replace(/\.[^/.]+$/, '')}.${converted.extension}`;
        const downloadUrl = URL.createObjectURL(converted.blob);
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.download = outputFileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);

        if (converted.notice) notices.push(converted.notice);
        results.push({ id: fileInfo.id, fileName: fileInfo.name, success: true });
      } catch (error) {
        results.push({
          id: fileInfo.id,
          fileName: fileInfo.name,
          success: false,
          error: error instanceof Error ? error.message : '转换失败'
        });
      }
    }
    notices.forEach(notice => alert(notice));
    finish(results);
  }, [files, rawFiles, options, fileSettings, targetFormat, defaultOutputDir, mapProgress, finish]);

  const handleOpenFile = useCallback(() => {
    if (!result?.outputPath) {
      alert('文件已由浏览器下载，请在下载记录中查看。');
      return;
    }
    if (window.electronAPI) window.electronAPI.openFile(result.outputPath);
  }, [result]);

  const handleOpenFolder = useCallback((outputPath?: string) => {
    const target = outputPath || result?.outputPath;
    if (!target) {
      alert('文件已由浏览器下载，请在下载记录中查看。');
      return;
    }
    if (window.electronAPI) window.electronAPI.showItemInFolder(target);
  }, [result]);

  const handleReset = useCallback(() => {
    setState('idle');
    setFiles([]);
    setRawFiles([]);
    setProgress(null);
    setResult(null);
    setBatchResults([]);
    setFileSettings([]);
  }, []);

  return {
    state,
    files,
    fileSettings,
    defaultOutputDir,
    setDefaultOutputDir,
    progress,
    result,
    batchResults,
    hiddenInputRef,
    handleFilesSelected,
    handleAddMore,
    handleHiddenInputChange,
    handleRemoveFile,
    handleFileFormatChange,
    handleFileOutputPathChange,
    handleConvert,
    handleOpenFile,
    handleOpenFolder,
    handleReset
  };
}
