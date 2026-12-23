/**
 * PDF 工具箱轻量串联流水线（v2.2 阶段 3）：合并 → 添加水印 → 设置打开密码。
 * 中间临时文件写入独立临时目录，无论成功或失败都在 finally 中清理。
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EncryptPdfOptions, PdfWatermarkOptions } from '../types';
import { addWatermark, encryptPdf, mergePdfs } from '../converter/pdf-tools';
import { renderWatermarkPng } from './watermark-renderer';

export interface PdfPipelineOptions {
  inputPaths: string[];
  outputPath: string;
  watermark?: PdfWatermarkOptions;
  encryptPassword?: string;
  encryptOptions?: EncryptPdfOptions;
}

export interface PdfPipelineResult {
  outputPath: string;
  steps: string[];
}

export async function runPdfPipeline(options: PdfPipelineOptions): Promise<PdfPipelineResult> {
  if (!Array.isArray(options.inputPaths) || options.inputPaths.length < 2) {
    throw new Error('请至少选择两个 PDF 文件');
  }
  if (!options.outputPath) throw new Error('缺少输出路径');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-pipeline-'));
  const steps: string[] = [];
  try {
    const mergedPath = path.join(tmpDir, 'merged.pdf');
    await mergePdfs(options.inputPaths, mergedPath);
    steps.push('merge');

    let current = mergedPath;
    if (options.watermark && options.watermark.text.trim()) {
      const watermarkedPath = path.join(tmpDir, 'watermarked.pdf');
      await addWatermark(current, watermarkedPath, options.watermark, renderWatermarkPng);
      current = watermarkedPath;
      steps.push('watermark');
    }

    if (options.encryptPassword && options.encryptPassword.trim()) {
      await encryptPdf(current, options.outputPath, options.encryptPassword, options.encryptOptions);
      steps.push('encrypt');
    } else {
      fs.copyFileSync(current, options.outputPath);
    }
    return { outputPath: options.outputPath, steps };
  } finally {
    // 清理所有中间临时文件，绝不残留带水印的明文 PDF
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
