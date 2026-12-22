import React, { useState, useCallback, useRef } from 'react';
import { FileInfo } from '../../types';
import {
  ACCEPT_EXTENSIONS,
  UNSUPPORTED_DOC_MESSAGE,
  createBrowserFileInfo,
  isUnsupportedDoc
} from '../utils/file';

interface FileDropZoneProps {
  onFilesSelected: (files: FileInfo[], rawFiles?: File[]) => void;
}

const FileDropZone: React.FC<FileDropZoneProps> = ({ onFilesSelected }) => {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const acceptFiles = useCallback(async (files: File[]) => {
    const supported = files.filter(file => {
      const ok = !isUnsupportedDoc(file.name);
      if (!ok) alert(UNSUPPORTED_DOC_MESSAGE);
      return ok;
    });
    if (supported.length === 0) return;

    if (window.electronAPI) {
      const infos: FileInfo[] = [];
      for (const file of supported) {
        try {
          const filePath = (file as File & { path?: string }).path || file.name;
          infos.push(await window.electronAPI.getFileInfo(filePath));
        } catch (error) {
          alert(error instanceof Error ? error.message : '无法读取文件信息');
        }
      }
      if (infos.length > 0) onFilesSelected(infos);
    } else {
      onFilesSelected(supported.map(createBrowserFileInfo), supported);
    }
  }, [onFilesSelected]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    void acceptFiles(Array.from(e.dataTransfer.files));
  }, [acceptFiles]);

  const handleSelectFiles = useCallback(async () => {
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
        if (infos.length > 0) onFilesSelected(infos);
      } catch (error) {
        console.error('Failed to select files:', error);
      }
    } else {
      fileInputRef.current?.click();
    }
  }, [onFilesSelected]);

  const handleFileInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    void acceptFiles(Array.from(e.target.files || []));
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [acceptFiles]);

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
      <div className="drop-zone-icon">{isDragging ? '📂' : '📁'}</div>
      <div className="drop-zone-text">{isDragging ? '松开鼠标添加文件' : '把文件拖到这里'}</div>
      <div className="drop-zone-hint">或者点击这里选择文件（支持批量选择）</div>
    </div>
  );
};

export default FileDropZone;
