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

/** 默认目标格式：避免与源格式相同造成覆盖 */
export function defaultTargetFormat(source: FileFormat, preferred: FileFormat): FileFormat {
  return source === preferred ? (preferred === 'pdf' ? 'docx' : 'pdf') : preferred;
}
