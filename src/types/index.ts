export type FileFormat = 'pdf' | 'docx' | 'md' | 'html' | 'txt';

export interface FileInfo {
  path: string;
  name: string;
  format: FileFormat;
  size: number;
}

export interface ConversionOptions {
  targetFormat: FileFormat;
  outputDir?: string;
  filename?: string;
  pageSize?: 'A4' | 'Letter' | 'Custom';
  margins?: 'narrow' | 'normal' | 'wide';
  pdfQuality?: 'standard' | 'high';
}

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
