import { FileInfo } from '../../types';
import { Translator } from '../../i18n';
import {
  collectFilesFromEntries,
  createBrowserFileInfo,
  isUnsupportedDoc,
  pathsToFileInfos
} from './file';

export interface DroppedFilePayload {
  infos: FileInfo[];
  raws: File[];
  warnings: string[];
  /** v2.8：拖入的 .zip 压缩包路径，交由主进程安全解压后弹清单 */
  zipPaths: string[];
}

/**
 * 统一解析拖入的文件/文件夹（Electron 走主进程路径递归扫描；浏览器走 FileSystemEntry）。
 * 供首屏 FileDropZone 与 v2.6 全局 GlobalDropOverlay 复用，保证行为完全一致。
 */
export async function parseDroppedDataTransfer(
  dt: DataTransfer,
  t: Translator
): Promise<DroppedFilePayload> {
  const files = Array.from(dt.files || []);
  const warnings: string[] = [];
  if (files.length === 0) return { infos: [], raws: [], warnings, zipPaths: [] };

  if (window.electronAPI) {
    const paths = files
      .map(file => (file as File & { path?: string }).path)
      .filter((value): value is string => !!value);
    if (paths.length > 0) {
      const zipPaths = paths.filter(p => p.toLowerCase().endsWith('.zip'));
      const nonZipPaths = paths.filter(p => !p.toLowerCase().endsWith('.zip'));
      const collected: string[] = [];
      const relativeDirs: string[] = [];
      let ignored = 0;
      let truncated = false;

      for (const target of nonZipPaths) {
        const scan = await window.electronAPI.scanFolder(target);
        collected.push(...scan.files);
        relativeDirs.push(...(scan.relativeDirs || scan.files.map(() => '')));
        ignored += scan.ignoredCount;
        truncated = truncated || scan.truncated;
      }

      const { infos, skipped } = await pathsToFileInfos(collected);
      const relMap = new Map<string, string>();
      collected.forEach((p, i) => relMap.set(p, relativeDirs[i] || ''));
      infos.forEach(info => { info.relativeDir = relMap.get(info.path) || ''; });

      if (skipped.length > 0) warnings.push(t('errUnsupportedDoc'));
      if (ignored > 0) warnings.push(t('noticeSkipped', { count: ignored }));
      if (truncated) warnings.push(t('noticeTruncated'));
      return { infos, raws: [], warnings, zipPaths };
    }
  }

  const browserZipPaths = files
    .map(file => (file as File & { path?: string }).path)
    .filter((value): value is string => !!value && value.toLowerCase().endsWith('.zip'));
  let browserFiles = files;
  const entries = Array.from(dt.items || [])
    .map(item => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => !!entry);
  if (entries.length > 0) browserFiles = await collectFilesFromEntries(entries);

  const supported = browserFiles.filter(file => {
    const ok = !isUnsupportedDoc(file.name);
    if (!ok) warnings.push(t('errUnsupportedDoc'));
    return ok;
  });
  return {
    infos: supported.map(createBrowserFileInfo),
    raws: supported,
    warnings: Array.from(new Set(warnings)),
    zipPaths: browserZipPaths
  };
}

/** 判断一次拖拽事件是否包含文件（避免选中文字拖拽误触发浮层） */
export function hasDraggedFiles(dt: DataTransfer | null): dt is DataTransfer {
  if (!dt) return false;
  return Array.from(dt.types || []).includes('Files');
}
