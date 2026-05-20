import React, { useState, useCallback, useRef } from 'react';
import { FileInfo, FileFormat } from '../../types';

interface FileDropZoneProps {
  onFilesSelected: (files: FileInfo[], rawFiles?: File[]) => void;
}

const getFileFormat = (filename: string): FileFormat => {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const formatMap: Record<string, FileFormat> = {
    pdf: 'pdf',
    doc: 'docx',
    docx: 'docx',
    md: 'md',
    markdown: 'md',
    html: 'html',
    htm: 'html',
    txt: 'txt'
  };
  return formatMap[ext] || 'txt';
};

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

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    // 在 Electron 环境中使用 electronAPI
    if (window.electronAPI) {
      const fileInfos: FileInfo[] = [];
      for (const file of files) {
        try {
          const info = await window.electronAPI.getFileInfo(file.path);
          fileInfos.push(info);
        } catch (error) {
          console.error('Failed to get file info:', error);
        }
      }
      if (fileInfos.length > 0) {
        onFilesSelected(fileInfos);
      }
    } else {
      // 在浏览器环境中使用 File API
      const fileInfos: FileInfo[] = files.map(file => ({
        path: file.name,
        name: file.name,
        format: getFileFormat(file.name),
        size: file.size
      }));
      onFilesSelected(fileInfos, files);
    }
  }, [onFilesSelected]);

  const handleSelectFiles = useCallback(async () => {
    // 在 Electron 环境中使用 electronAPI
    if (window.electronAPI) {
      try {
        const filePaths = await window.electronAPI.selectFiles();
        if (filePaths.length === 0) return;

        const fileInfos: FileInfo[] = [];
        for (const filePath of filePaths) {
          try {
            const info = await window.electronAPI.getFileInfo(filePath);
            fileInfos.push(info);
          } catch (error) {
            console.error('Failed to get file info:', error);
          }
        }

        if (fileInfos.length > 0) {
          onFilesSelected(fileInfos);
        }
      } catch (error) {
        console.error('Failed to select files:', error);
      }
    } else {
      // 在浏览器环境中使用原生文件选择
      fileInputRef.current?.click();
    }
  }, [onFilesSelected]);

  const handleFileInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const fileInfos: FileInfo[] = files.map(file => ({
      path: file.name,
      name: file.name,
      format: getFileFormat(file.name),
      size: file.size
    }));

    onFilesSelected(fileInfos, files);
    // 重置 input 以便可以再次选择相同文件
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [onFilesSelected]);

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
        accept=".pdf,.doc,.docx,.md,.html,.htm,.txt"
        style={{ display: 'none' }}
        onChange={handleFileInputChange}
      />
      <div className="drop-zone-icon">
        {isDragging ? '📂' : '📁'}
      </div>
      <div className="drop-zone-text">
        {isDragging ? '松开鼠标添加文件' : '把文件拖到这里'}
      </div>
      <div className="drop-zone-hint">
        或者点击这里选择文件（支持批量选择）
      </div>
    </div>
  );
};

export default FileDropZone;
