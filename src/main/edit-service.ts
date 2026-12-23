/**
 * 轻量编辑重导出服务（v2.5 阶段 2）
 * 将编辑后的文本写入临时文件，复用既有 FileConverter 管线导出合法 PDF / DOCX / HTML，
 * 完成后始终清理临时文件，避免污染用户目录。
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConversionResult, FileFormat } from '../types';

export const MAX_EDIT_BYTES = 10 * 1024 * 1024;

export interface EditExportParams {
  sourcePath: string;
  content: string;
  targetFormat: Extract<FileFormat, 'pdf' | 'docx' | 'html'>;
  outputPath: string;
}

export type EditConverter = (
  inputPath: string,
  options: { targetFormat: FileFormat; outputPath: string; conflictStrategy: 'auto-number' }
) => Promise<ConversionResult>;

/** 由源文件格式推导临时文件扩展名，确保转换器按正确格式解析编辑后的内容 */
export function tempExtensionFor(sourcePath: string): string {
  const ext = path.extname(sourcePath).toLowerCase();
  if (ext === '.md' || ext === '.markdown') return '.md';
  if (ext === '.html' || ext === '.htm') return '.html';
  return '.txt';
}

export async function exportEditedContent(
  params: EditExportParams,
  convert: EditConverter
): Promise<ConversionResult> {
  const ext = tempExtensionFor(params.sourcePath);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-edit-'));
  const tempPath = path.join(tempDir, `edited${ext}`);
  try {
    fs.writeFileSync(tempPath, params.content, 'utf-8');
    return await convert(tempPath, {
      targetFormat: params.targetFormat,
      outputPath: params.outputPath,
      conflictStrategy: 'auto-number'
    });
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* 忽略临时目录清理失败 */ }
  }
}
