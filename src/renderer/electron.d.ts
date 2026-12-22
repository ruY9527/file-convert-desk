import { FileFormat, FileInfo, ConversionOptions, ConversionProgress } from '../types';

interface ElectronAPI {
  selectFiles(): Promise<string[]>;
  selectFolder(): Promise<string>;
  selectOutputDir(): Promise<string>;
  getDefaultOutputDir(): Promise<string>;
  convertFile(inputPath: string, options: ConversionOptions): Promise<{ success: boolean; outputPath?: string; error?: string }>;
  getFileInfo(filePath: string): Promise<FileInfo>;
  openFile(filePath: string): Promise<void>;
  openFolder(folderPath: string): Promise<void>;
  showItemInFolder(filePath: string): Promise<void>;
  onConversionProgress(callback: (progress: ConversionProgress) => void): void;
  removeConversionProgressListener(): void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
