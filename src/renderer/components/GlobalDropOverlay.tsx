import React, { useEffect, useRef, useState } from 'react';
import { FileInfo } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { hasDraggedFiles, parseDroppedDataTransfer } from '../utils/drop';
import { Upload } from './Icons';

interface GlobalDropOverlayProps {
  /** 转换进行中：拖入文件仅提示，不打断当前队列 */
  busy: boolean;
  onAppend: (infos: FileInfo[], raws: File[]) => void;
  onBusyDrop: () => void;
  /** v2.8：拖入 .zip 压缩包 */
  onZipDrop?: (zipPath: string) => void;
}

/**
 * v2.6 阶段 3：窗口级全局拖拽接收层。
 * 使用 dragCounterRef 计数抵消子元素 dragenter/dragleave 抖动，任意页面拖入文件均可追加到转换队列。
 */
const GlobalDropOverlay: React.FC<GlobalDropOverlayProps> = ({ busy, onAppend, onBusyDrop, onZipDrop }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [visible, setVisible] = useState(false);
  const dragCounterRef = useRef(0);
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const reset = () => {
      dragCounterRef.current = 0;
      setVisible(false);
    };

    const onDragEnter = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      dragCounterRef.current += 1;
      setVisible(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current <= 0) setVisible(false);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      reset();
      if (busyRef.current) {
        onBusyDrop();
        return;
      }
      void parseDroppedDataTransfer(e.dataTransfer, t).then(payload => {
        payload.warnings.forEach(message => toast(message, 'warning'));
        if (payload.zipPaths.length > 0 && onZipDrop) onZipDrop(payload.zipPaths[0]);
        if (payload.infos.length > 0) onAppend(payload.infos, payload.raws);
      });
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('blur', reset);
    };
  }, [t, toast, onAppend, onBusyDrop, onZipDrop]);

  return visible ? (
    <div className="global-drop-overlay" role="status" aria-live="polite">
      <div className={`global-drop-card ${busy ? 'busy' : ''}`}>
        <Upload size={32} />
        <div className="global-drop-text">{busy ? t('globalDropBusy') : t('globalDropHint')}</div>
      </div>
    </div>
  ) : null;
};

export default GlobalDropOverlay;
