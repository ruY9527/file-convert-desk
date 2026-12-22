import React, { useState, useCallback, useRef } from 'react';
import { FileInfo } from '../../types';
import {
  ACCEPT_EXTENSIONS,
  UNSUPPORTED_DOC_MESSAGE,
  collectFilesFromEntries,
  createBrowserFileInfo,
  isUnsupportedDoc,
  pathsToFileInfos
} from '../utils/file';

interface FileDropZoneProps {
  onFilesSelected: (files: FileInfo[], rawFiles?: File[]) => void;
}

const FileDropZone: React.FC<FileDropZoneProps> = ({ onFilesSelected }) => {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  /** Electron：按路径扫描（支持文件夹递归）；浏览器：直接用 File 列表 */
  const acceptElectronPaths = useCallback(async (paths: string[]) => {
    const collected: string[] = [];
    let ignored = 0;
    let truncated = false;

    for (const target of paths) {
      const scan = await window.electronAPI!.scanFolder(target);
      collected.push(...scan.files);
      ignored += scan.ignoredCount;
      truncated = truncated || scan.truncated;
    }

    const { infos, skipped } = await pathsToFileInfos(collected);
    if (infos.length > 0) onFilesSelected(infos);
    if (skipped.length > 0) alert(UNSUPPORTED_DOC_MESSAGE);

    const notices: string[] = [];
    if (ignored > 0) notices.push(`已跳过 ${ignored} 个不支持的文件。`);
    if (truncated) notices.push('文件较多，最多只添加了 500 个。');
    if (notices.length > 0) alert(notices.join('\n'));
  }, [onFilesSelected]);

  const acceptBrowserFiles = useCallback(async (files: File[]) => {
    const supported = files.filter(file => {
      const ok = !isUnsupportedDoc(file.name);
      if (!ok) alert(UNSUPPORTED_DOC_MESSAGE);
      return ok;
    });
    if (supported.length === 0) return;
    onFilesSelected(supported.map(createBrowserFileInfo), supported);
  }, [onFilesSelected]);

  const acceptFiles = useCallback(async (files: File[]) => {
    if (!window.electronAPI) {
      await acceptBrowserFiles(files);
      return;
    }
    const paths = files
      .map(file => (file as File & { path?: string }).path)
      .filter((value): value is string => !!value);
    if (paths.length > 0) await acceptElectronPaths(paths);
    else await acceptBrowserFiles(files);
  }, [acceptBrowserFiles, acceptElectronPaths]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (window.electronAPI) {
      void acceptFiles(Array.from(e.dataTransfer.files));
      return;
    }

    const entries = Array.from(e.dataTransfer.items)
      .map(item => item.webkitGetAsEntry())
      .filter((entry): entry is FileSystemEntry => !!entry);
    if (entries.length > 0) {
      void collectFilesFromEntries(entries).then(acceptBrowserFiles);
    } else {
      void acceptBrowserFiles(Array.from(e.dataTransfer.files));
    }
  }, [acceptFiles, acceptBrowserFiles]);

  const handleSelectFiles = useCallback(async () => {
    if (window.electronAPI) {
      try {
        const paths = await window.electronAPI.selectFiles();
        if (paths.length > 0) await acceptElectronPaths(paths);
      } catch (error) {
        console.error('选择文件失败:', error);
      }
    } else {
      fileInputRef.current?.click();
    }
  }, [acceptElectronPaths]);

  const handleSelectFolder = useCallback(async () => {
    if (window.electronAPI) {
      try {
        const folder = await window.electronAPI.selectFolder();
        if (folder) await acceptElectronPaths([folder]);
      } catch (error) {
        console.error('选择文件夹失败:', error);
      }
    } else {
      folderInputRef.current?.click();
    }
  }, [acceptElectronPaths]);

  const handleFileInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    void acceptBrowserFiles(Array.from(e.target.files || []));
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [acceptBrowserFiles]);

  const handleFolderInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    void acceptBrowserFiles(Array.from(e.target.files || []));
    if (folderInputRef.current) folderInputRef.current.value = '';
  }, [acceptBrowserFiles]);

  return (
    <div
      className={`drop-zone ${isDragging ? 'dragging' : ''}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onClick={handleSelectFiles}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_EXTENSIONS}
        style={{ display: 'none' }}
        onChange={handleFileInputChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...{ webkitdirectory: '', directory: '' }}
        style={{ display: 'none' }}
        onChange={handleFolderInputChange}
      />
      <div className="drop-zone-icon">{isDragging ? '📂' : '📁'}</div>
      <div className="drop-zone-text">{isDragging ? '松开鼠标添加文件' : '把文件或文件夹拖到这里'}</div>
      <div className="drop-zone-hint">点击选择文件 · 一次最多添加 500 个</div>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        style={{ marginTop: '16px' }}
        onClick={(e) => { e.stopPropagation(); void handleSelectFolder(); }}
      >
        选择整个文件夹
      </button>
    </div>
  );
};

export default FileDropZone;
