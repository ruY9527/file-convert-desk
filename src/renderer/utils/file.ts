import { FileFormat, FileInfo, createFileInfo } from '../../types';

export const SUPPORTED_FORMATS: FileFormat[] = ['pdf', 'docx', 'md', 'html', 'txt'];
export const ACCEPT_EXTENSIONS = '.pdf,.docx,.md,.markdown,.html,.htm,.txt';
export const UNSUPPORTED_DOC_MESSAGE = '暂不支持旧版 .doc 二进制格式，请先用 Word/WPS 另存为 .docx 后再转换';

export const FORMAT_ICONS: Record<FileFormat, string> = {
  pdf: '📄',
  docx: '📝',
  md: '📋',
  html: '🌐',
  txt: '📃'
};

export const FORMAT_NAMES: Record<FileFormat, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  md: 'Markdown',
  html: 'HTML',
  txt: 'TXT'
};

export function getFileFormat(filename: string): FileFormat {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const formatMap: Record<string, FileFormat> = {
    pdf: 'pdf',
    docx: 'docx',
    md: 'md',
    markdown: 'md',
    html: 'html',
    htm: 'html',
    txt: 'txt'
  };
  return formatMap[ext] || 'txt';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isUnsupportedDoc(filename: string): boolean {
  return /\.doc$/i.test(filename);
}

export function createBrowserFileInfo(file: File): FileInfo {
  return createFileInfo(file.name, file.name, getFileFormat(file.name), file.size);
}

/** 将 Electron 路径列表批量转换为 FileInfo，返回无法读取的路径 */
export async function pathsToFileInfos(paths: string[]): Promise<{ infos: FileInfo[]; skipped: string[] }> {
  const infos: FileInfo[] = [];
  const skipped: string[] = [];
  for (const filePath of paths) {
    if (isUnsupportedDoc(filePath)) {
      skipped.push(filePath);
      continue;
    }
    try {
      infos.push(await window.electronAPI!.getFileInfo(filePath));
    } catch {
      skipped.push(filePath);
    }
  }
  return { infos, skipped };
}

/** 浏览器端递归读取拖入的目录（受浏览器安全限制，仅能读取用户主动拖入的内容） */
export async function collectFilesFromEntries(entries: FileSystemEntry[]): Promise<File[]> {
  const collect = async (entry: FileSystemEntry): Promise<File[]> => {
    if (entry.isFile) {
      return [await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject))];
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const found: File[] = [];
      for (;;) {
        const children = await new Promise<FileSystemEntry[]>(resolve => reader.readEntries(resolve));
        if (children.length === 0) break;
        for (const child of children) {
          found.push(...await collect(child));
          if (found.length >= 500) return found;
        }
      }
      return found;
    }
    return [];
  };

  const groups = await Promise.all(entries.map(collect));
  return groups.flat();
}

/** 智能推荐：每种源格式最合适的目标格式 */
export const RECOMMENDED_FORMAT: Record<FileFormat, FileFormat> = {
  pdf: 'docx',
  docx: 'pdf',
  md: 'pdf',
  html: 'md',
  txt: 'docx'
};

/** 可选目标格式：过滤掉源格式自身，避免同格式覆盖 */
export function availableTargets(source: FileFormat): FileFormat[] {
  return SUPPORTED_FORMATS.filter(format => format !== source);
}

/** 默认目标格式：与源格式相同时改用智能推荐 */
export function defaultTargetFormat(source: FileFormat, preferred: FileFormat): FileFormat {
  return source === preferred ? RECOMMENDED_FORMAT[source] : preferred;
}
