export type FileFormat = 'pdf' | 'docx' | 'md' | 'html' | 'txt';

export interface FileInfo {
  /** 稳定唯一标识，用于 React 列表 key */
  id: string;
  path: string;
  name: string;
  format: FileFormat;
  size: number;
}

export function createFileInfo(path: string, name: string, format: FileFormat, size: number): FileInfo {
  return {
    id: `${path}:${Date.now()}:${Math.random().toString(36).slice(2)}`,
    path,
    name,
    format,
    size
  };
}

export interface ConversionOptions {
  targetFormat: FileFormat;
  /** 目标目录（完整路径会自动由 outputPath 指定） */
  outputDir?: string;
  /** 不含扩展名的目标文件名 */
  filename?: string;
  /** 完整目标文件路径；优先级高于 outputDir / filename */
  outputPath?: string;
  pageSize?: 'A4' | 'Letter' | 'Custom';
  margins?: 'narrow' | 'normal' | 'wide';
  pdfQuality?: 'standard' | 'high';
}

/** Electron 主进程注入的 HTML → PDF 渲染器（返回真实 PDF Buffer） */
export type HtmlToPdfRenderer = (html: string, options?: ConversionOptions) => Promise<Buffer>;

export interface ConversionResult {
  success: boolean;
  outputPath?: string;
  error?: string;
  duration?: number;
}

export interface ConversionProgress {
  status: 'reading' | 'converting' | 'writing' | 'completed' | 'error';
  progress: number;
  message?: string;
}

export type ConversionCallback = (progress: ConversionProgress) => void;
