import React, { useState, useCallback, useRef } from 'react';
import { FileInfo } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { ACCEPT_EXTENSIONS, createBrowserFileInfo, isUnsupportedDoc, pathsToFileInfos } from '../utils/file';
import { hasDraggedFiles, parseDroppedDataTransfer } from '../utils/drop';
import { Archive, Clipboard, Folder, FolderOpen, Link } from './Icons';

interface FileDropZoneProps {
  onFilesSelected: (files: FileInfo[], rawFiles?: File[]) => void;
  onZipDrop?: (zipPath: string) => void;
  onOpenZip?: () => void;
  onOpenUrl?: () => void;
  onPasteClipboard?: () => void;
}

const FileDropZone: React.FC<FileDropZoneProps> = ({ onFilesSelected, onZipDrop, onOpenZip, onOpenUrl, onPasteClipboard }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!hasDraggedFiles(e.dataTransfer)) return;
    dragCounterRef.current += 1;
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current <= 0) setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const acceptElectronPaths = useCallback(async (paths: string[]) => {
    const collected: string[] = [];
    const relativeDirs: string[] = [];
    let ignored = 0;
    let truncated = false;

    for (const target of paths) {
      const scan = await window.electronAPI!.scanFolder(target);
      collected.push(...scan.files);
      relativeDirs.push(...(scan.relativeDirs || scan.files.map(() => '')));
      ignored += scan.ignoredCount;
      truncated = truncated || scan.truncated;
    }

    const { infos, skipped } = await pathsToFileInfos(collected);
    const relMap = new Map<string, string>();
    collected.forEach((p, i) => relMap.set(p, relativeDirs[i] || ''));
    infos.forEach(info => { info.relativeDir = relMap.get(info.path) || ''; });
    if (infos.length > 0) onFilesSelected(infos);
    if (skipped.length > 0) toast(t('errUnsupportedDoc'), 'warning');

    const notices: string[] = [];
    if (ignored > 0) notices.push(t('noticeSkipped', { count: ignored }));
    if (truncated) notices.push(t('noticeTruncated'));
    if (notices.length > 0) toast(notices.join('\n'), 'warning');
  }, [onFilesSelected, t, toast]);

  const acceptBrowserFiles = useCallback(async (files: File[]) => {
    const supported = files.filter(file => {
      const ok = !isUnsupportedDoc(file.name);
      if (!ok) toast(t('errUnsupportedDoc'), 'warning');
      return ok;
    });
    if (supported.length === 0) return;
    onFilesSelected(supported.map(createBrowserFileInfo), supported);
  }, [onFilesSelected, t, toast]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);
    void parseDroppedDataTransfer(e.dataTransfer, t).then(payload => {
      payload.warnings.forEach(message => toast(message, 'warning'));
      if (payload.zipPaths.length > 0 && onZipDrop) onZipDrop(payload.zipPaths[0]);
      if (payload.infos.length > 0) onFilesSelected(payload.infos, payload.raws);
    });
  }, [onFilesSelected, onZipDrop, t, toast]);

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
      role="button"
      tabIndex={0}
      aria-label={t('dropHint')}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleSelectFiles();
        }
      }}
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
      <div className="drop-zone-icon">
        {isDragging ? <FolderOpen size={40} /> : <Folder size={40} />}
      </div>
      <div className="drop-zone-text">{isDragging ? t('dropDragging') : t('dropHint')}</div>
      <div className="drop-zone-hint">{t('dropSubHint')}</div>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        style={{ marginTop: '16px' }}
        onClick={(e) => { e.stopPropagation(); void handleSelectFolder(); }}
      >
        {t('selectFolder')}
      </button>
      {(onOpenZip || onOpenUrl || onPasteClipboard) && (
        <div className="drop-zone-extra">
          {onPasteClipboard && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title={t('clipboardPasteHint')}
              onClick={e => { e.stopPropagation(); onPasteClipboard(); }}
            ><Clipboard /> {t('clipboardPaste')}</button>
          )}
          {onOpenZip && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={e => { e.stopPropagation(); onOpenZip(); }}
            ><Archive /> {t('zipImportTitle')}</button>
          )}
          {onOpenUrl && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={e => { e.stopPropagation(); onOpenUrl(); }}
            ><Link /> {t('urlConvertTitle')}</button>
          )}
        </div>
      )}
    </div>
  );
};

export default FileDropZone;
