/**
 * PDF 工具领域 IPC：合并/拆分/书签/水印/元数据/整理/转图/图转PDF/压缩/加密/页码/N-up/标注/签名/流水线。
 */
import { app, ipcMain } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { renderPdfThumbnails } from '../preview-service';
import { runPdfBatch, PdfBatchResult } from '../../converter/pdf-tools';
import { CompressionPreset, EncryptPdfOptions, ImagesToPdfOptions, PageSpec, PdfCompressResult, PdfMetadata, PdfSplitMode, PdfToImageOptions, PdfToImageResult, PdfWatermarkOptions } from '../../types';
import {
  addPageNumbersToPdf, addWatermark, decryptPdf, detectBlankPages, encryptPdf, getPdfMetadata,
  mergePdfs, nUpPdf, organizePdf, splitPdf, splitPdfByOutline, stripPdfMetadata, updatePdfMetadata,
  MergePdfsOptions
} from '../../converter/pdf-tools';
import { bookmarksToMarkdown, markdownToBookmarks, PdfBookmarkNode, readPdfBookmarks, writePdfBookmarks } from '../../converter/pdf-bookmarks';
import { normalizePdfPages, PdfNormalizeOptions } from '../../converter/pdf-page-box';
import { imposeBooklet, splitPdfSpreads } from '../../converter/pdf-booklet';
import { extractPdfAnnotations, ExtractPdfAnnotationsOptions } from '../../converter/pdf-annotations';
import { applyBatesNumbering, BatesNumberingOptions } from '../../converter/pdf-bates';
import {
  composeIdCardToA4, composeReceiptsGridToA4, IdCardComposeOptions, ReceiptGridOptions
} from '../../converter/pdf-sheet-composer';
import {
  batchFillPdfForm, extractPdfFormsToTable, fillPdfForm, inspectPdfForm,
  PdfFormBatchFillOptions, PdfFormExtractOptions
} from '../../converter/pdf-form';
import { comparePdfsVisually, PdfVisualDiffOptions } from '../../converter/pdf-visual-diff';
import { renderWatermarkPng } from '../watermark-renderer';
import { exportPdfToImages } from '../../converter/pdf-image-exporter';
import { imagesToPdf } from '../../converter/image-to-pdf';
import { compressPdf } from '../../converter/pdf-compressor';
import { annotatePdf, PdfAnnotation } from '../../converter/pdf-annotate';
import { deleteSignature, importSignature, listSignatures, renameSignature, saveSignature } from '../signature-store';
import { mergeOutputsToSinglePdf, packOutputsToZip } from '../post-process';
import {
  runPdfPipeline, PdfPipelineOptions, PdfPipelineRecipe, deletePdfRecipe, loadPdfRecipes,
  runPdfRecipe, upsertPdfRecipe
} from '../pdf-pipeline';
import { IpcContext } from './context';
import { assertEnum, assertNonEmptyString } from './validate';

export function registerPdfIpc(_ctx: IpcContext): void {
  /* ========== v2.5 阶段 3：PDF 签名、印章、真实打码与文字标注 ========== */

  ipcMain.handle('pdf-annotate', async (
    _event, inputPath: string, outputPath: string, annotations: PdfAnnotation[]
  ): Promise<string> => annotatePdf(inputPath, outputPath, annotations));

  ipcMain.handle('pdf-page-count', async (_event, inputPath: string): Promise<number> => {
    const { PDFDocument } = await import('pdf-lib');
    return (await PDFDocument.load(fs.readFileSync(inputPath))).getPageCount();
  });

  ipcMain.handle('signature-list', async () => listSignatures(app.getPath('userData')));
  ipcMain.handle('signature-save', async (_event, name: string, pngDataUrl: string) =>
    saveSignature(app.getPath('userData'), name, pngDataUrl));
  ipcMain.handle('signature-import', async (_event, sourcePath: string, name?: string) =>
    importSignature(app.getPath('userData'), sourcePath, name));
  ipcMain.handle('signature-rename', async (_event, id: string, name: string) =>
    renameSignature(app.getPath('userData'), id, name));
  ipcMain.handle('signature-delete', async (_event, id: string) =>
    deleteSignature(app.getPath('userData'), id));

  /* ========== v1.2 前置补齐 / v2.1 阶段 3：PDF 工具箱 ========== */

  ipcMain.handle('pdf-merge', async (
    _event, inputPaths: string[], outputPath: string, options?: MergePdfsOptions
  ): Promise<string> => {
    return mergePdfs(inputPaths, outputPath, options);
  });

  /* ========== v3.5 阶段 1：PDF 书签引擎与页面尺寸统一/裁边 ========== */

  ipcMain.handle('pdf-bookmarks-read', async (
    _event, inputPath: string, password?: string
  ): Promise<{ numPages: number; bookmarks: PdfBookmarkNode[] }> =>
    readPdfBookmarks(assertNonEmptyString(inputPath, 'PDF 路径'), typeof password === 'string' ? password : undefined));

  ipcMain.handle('pdf-bookmarks-write', async (
    _event, options: { inputPath: string; outputPath: string; bookmarks: PdfBookmarkNode[] }
  ): Promise<string> => {
    if (!options || typeof options !== 'object') throw new Error('缺少书签写入参数');
    return writePdfBookmarks(
      assertNonEmptyString(options.inputPath, '输入 PDF 路径'),
      assertNonEmptyString(options.outputPath, '输出 PDF 路径'),
      Array.isArray(options.bookmarks) ? options.bookmarks : []
    );
  });

  ipcMain.handle('pdf-bookmarks-export-md', async (
    _event, options: { bookmarks: PdfBookmarkNode[]; outputPath: string }
  ): Promise<string> => {
    if (!options || typeof options !== 'object') throw new Error('缺少 Markdown 导出参数');
    const outputPath = assertNonEmptyString(options.outputPath, '输出路径');
    const content = bookmarksToMarkdown(Array.isArray(options.bookmarks) ? options.bookmarks : []);
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    fs.writeFileSync(outputPath, content, 'utf-8');
    return outputPath;
  });

  ipcMain.handle('pdf-bookmarks-import-md', async (
    _event, markdownPath: string
  ): Promise<PdfBookmarkNode[]> => {
    const file = assertNonEmptyString(markdownPath, 'Markdown 目录文件路径');
    if (!fs.existsSync(file)) throw new Error('找不到 Markdown 目录文件');
    return markdownToBookmarks(fs.readFileSync(file, 'utf-8'));
  });

  ipcMain.handle('pdf-normalize', async (
    _event, options: PdfNormalizeOptions & { inputPath: string; outputPath: string }
  ): Promise<string> => {
    if (!options || typeof options !== 'object') throw new Error('缺少页面规范化参数');
    return normalizePdfPages(
      assertNonEmptyString(options.inputPath, '输入 PDF 路径'),
      assertNonEmptyString(options.outputPath, '输出 PDF 路径'),
      options
    );
  });

  /* ========== v3.7 阶段 1：PDF 双页对开切分与骑马钉小册子拼版 ========== */

  ipcMain.handle('pdf-split-spread', async (
    _event, options: { inputPath: string; outputPath: string; direction?: 'horizontal' | 'vertical'; splitRatio?: number; readingOrder?: 'ltr' | 'rtl'; keepFirstSingle?: boolean; keepLastSingle?: boolean }
  ): Promise<string> => {
    if (!options || typeof options !== 'object') throw new Error('缺少对开切分参数');
    return splitPdfSpreads({
      inputPath: assertNonEmptyString(options.inputPath, '输入 PDF 路径'),
      outputPath: assertNonEmptyString(options.outputPath, '输出 PDF 路径'),
      direction: options.direction,
      splitRatio: options.splitRatio,
      readingOrder: options.readingOrder,
      keepFirstSingle: options.keepFirstSingle === true,
      keepLastSingle: options.keepLastSingle === true
    });
  });

  ipcMain.handle('pdf-booklet', async (
    _event, options: { inputPath: string; outputPath: string; sheetSize?: 'A4' | 'Letter'; binding?: 'left' | 'right' }
  ): Promise<string> => {
    if (!options || typeof options !== 'object') throw new Error('缺少小册子拼版参数');
    return imposeBooklet({
      inputPath: assertNonEmptyString(options.inputPath, '输入 PDF 路径'),
      outputPath: assertNonEmptyString(options.outputPath, '输出 PDF 路径'),
      sheetSize: options.sheetSize,
      binding: options.binding
    });
  });

  ipcMain.handle('pdf-split', async (
    _event, inputPath: string, rangeInput: string, outputDir: string, mode: PdfSplitMode
  ): Promise<string[]> => {
    return splitPdf(inputPath, rangeInput, outputDir, mode);
  });

  ipcMain.handle('pdf-watermark', async (
    _event, inputPath: string, outputPath: string, options: PdfWatermarkOptions
  ): Promise<string> => {
    return addWatermark(inputPath, outputPath, options, renderWatermarkPng);
  });

  ipcMain.handle('pdf-get-metadata', async (_event, inputPath: string): Promise<PdfMetadata> =>
    getPdfMetadata(inputPath));

  ipcMain.handle('pdf-update-metadata', async (
    _event, inputPath: string, outputPath: string, metadata: PdfMetadata
  ): Promise<string> => updatePdfMetadata(inputPath, outputPath, metadata));

  ipcMain.handle('pdf-strip-metadata', async (
    _event, inputPath: string, outputPath: string
  ): Promise<string> => stripPdfMetadata(inputPath, outputPath));

  ipcMain.handle('pdf-split-outline', async (
    _event, inputPath: string, outputDir: string
  ): Promise<string[]> => splitPdfByOutline(inputPath, outputDir));

  ipcMain.handle('pdf-to-images', async (
    _event, options: PdfToImageOptions
  ): Promise<PdfToImageResult> => exportPdfToImages(options));

  ipcMain.handle('pdf-organize', async (
    _event, inputPath: string, outputPath: string, pages: PageSpec[]
  ): Promise<string> => organizePdf(inputPath, outputPath, pages));

  ipcMain.handle('pdf-encrypt', async (
    _event, inputPath: string, outputPath: string, userPassword: string, options?: EncryptPdfOptions
  ): Promise<string> => encryptPdf(inputPath, outputPath, userPassword, options));

  /** 解密失败时返回结构化错误码，严禁记录或返回密码本身 */
  ipcMain.handle('pdf-decrypt', async (
    _event, inputPath: string, outputPath: string, password: string
  ): Promise<{ success: boolean; outputPath?: string; code?: string; error?: string }> => {
    assertNonEmptyString(inputPath, '输入文件路径');
    assertNonEmptyString(outputPath, '输出文件路径');
    try {
      return { success: true, outputPath: await decryptPdf(inputPath, outputPath, password) };
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as { code: unknown }).code)
        : undefined;
      return {
        success: false,
        code: code === 'PASSWORD_INCORRECT' || code === 'PASSWORD_REQUIRED' ? code : undefined,
        error: code ? (error instanceof Error ? error.message : '密码错误') : '文件打不开，可能不是有效的 PDF'
      };
    }
  });

  ipcMain.handle('pdf-thumbnails', async (
    _event, filePath: string, pageIndices: number[], scale?: number
  ) => renderPdfThumbnails(filePath, pageIndices, scale));

  ipcMain.handle('postprocess-merge-pdfs', async (_event, outputPaths: string[]): Promise<string> =>
    mergeOutputsToSinglePdf(outputPaths));

  ipcMain.handle('postprocess-zip', async (_event, outputPaths: string[], zipPath: string): Promise<string> =>
    packOutputsToZip(outputPaths, zipPath));

  /** 工具箱串联流水线：合并 → 水印 → 加密，自动清理临时文件 */
  ipcMain.handle('pdf-pipeline', async (_event, options: PdfPipelineOptions) =>
    runPdfPipeline(options));

  /* ========== v3.4 阶段 2：5 个高频工具批量模式 + 可编排 Recipe ========== */

  ipcMain.handle('pdf-batch-run', async (
    _event, options: { tool: string; inputPaths: string[]; outputDir: string; params?: Record<string, unknown> }
  ): Promise<PdfBatchResult> => {
    const tool = assertEnum(options.tool, ['watermark', 'compress', 'page-numbers', 'encrypt', 'strip-metadata'] as const, '批量工具');
    const inputPaths = Array.isArray(options.inputPaths) ? options.inputPaths : [];
    const outputDir = assertNonEmptyString(options.outputDir, '输出目录');
    const params = options.params || {};
    const suffix = tool === 'watermark' ? '-watermarked'
      : tool === 'compress' ? '-compressed'
        : tool === 'page-numbers' ? '-numbered'
          : tool === 'encrypt' ? '-encrypted' : '-clean';
    return runPdfBatch(inputPaths, outputDir, suffix, async (inputPath, outputPath) => {
      switch (tool) {
        case 'watermark':
          return addWatermark(inputPath, outputPath, params as unknown as PdfWatermarkOptions, renderWatermarkPng);
        case 'compress':
          return (await compressPdf({
            inputPath, outputPath,
            preset: params.preset === 'light' || params.preset === 'extreme' ? params.preset : 'balanced'
          })).outputPath;
        case 'page-numbers':
          return addPageNumbersToPdf(inputPath, outputPath, params as Parameters<typeof addPageNumbersToPdf>[2]);
        case 'encrypt':
          // 密码仅在内存中传递，绝不写入日志/Recipe/历史
          return encryptPdf(inputPath, outputPath, assertNonEmptyString(params.password, 'PDF 打开密码'));
        case 'strip-metadata':
          return stripPdfMetadata(inputPath, outputPath);
      }
    });
  });

  ipcMain.handle('pdf-recipes-list', async (): Promise<PdfPipelineRecipe[]> => loadPdfRecipes(app.getPath('userData')));

  ipcMain.handle('pdf-recipes-save', async (_event, data: unknown): Promise<PdfPipelineRecipe[]> =>
    upsertPdfRecipe(app.getPath('userData'), data));

  ipcMain.handle('pdf-recipes-delete', async (_event, id: string): Promise<PdfPipelineRecipe[]> =>
    deletePdfRecipe(app.getPath('userData'), assertNonEmptyString(id, 'Recipe ID')));

  ipcMain.handle('pdf-recipe-run', async (
    _event, options: { inputPaths: string[]; outputPath: string; recipe: PdfPipelineRecipe; password?: string }
  ) => runPdfRecipe({
    inputPaths: options.inputPaths,
    outputPath: assertNonEmptyString(options.outputPath, '输出路径'),
    recipe: options.recipe,
    password: options.password
  }));

  /* ========== v2.3 阶段 1：图片转 PDF 与 PDF 压缩瘦身 ========== */

  ipcMain.handle('images-to-pdf', async (_event, options: ImagesToPdfOptions): Promise<string> =>
    imagesToPdf(options));

  ipcMain.handle('pdf-compress', async (
    _event, inputPath: string, outputPath: string, preset: CompressionPreset
  ): Promise<PdfCompressResult> => compressPdf({
    inputPath, outputPath,
    preset: assertEnum(preset, ['light', 'balanced', 'extreme'] as const, '压缩预设')
  }));

  /* ========== v2.3 阶段 3：PDF 进阶小工具 ========== */

  ipcMain.handle('pdf-detect-blank', async (_event, inputPath: string): Promise<number[]> =>
    detectBlankPages(inputPath));

  ipcMain.handle('pdf-add-page-numbers', async (
    _event, inputPath: string, outputPath: string, pageOptions?: Parameters<typeof addPageNumbersToPdf>[2]
  ): Promise<string> => addPageNumbersToPdf(inputPath, outputPath, pageOptions));

  ipcMain.handle('pdf-nup', async (
    _event, inputPath: string, outputPath: string, perSheet: 2 | 4
  ): Promise<string> => nUpPdf(inputPath, outputPath, assertEnum(perSheet, [2, 4] as const, '每页拼版数')));

  /* ========== v3.6 阶段 1：PDF 表单（AcroForm）与逐页视觉对比 ========== */

  ipcMain.handle('pdf-form-inspect', async (_event, inputPath: string) =>
    inspectPdfForm(assertNonEmptyString(inputPath, 'PDF 表单路径')));

  ipcMain.handle('pdf-form-fill', async (
    _event, options: { inputPath: string; outputPath: string; values: Record<string, string | boolean | string[]>; flatten?: boolean }
  ) => {
    if (!options || typeof options !== 'object') throw new Error('缺少 PDF 表单填写参数');
    return fillPdfForm(
      assertNonEmptyString(options.inputPath, '输入 PDF 路径'),
      assertNonEmptyString(options.outputPath, '输出 PDF 路径'),
      options.values || {},
      { flatten: Boolean(options.flatten) }
    );
  });

  ipcMain.handle('pdf-form-batch-fill', async (_event, options: PdfFormBatchFillOptions) => {
    if (!options || typeof options !== 'object') throw new Error('缺少批量填表参数');
    return batchFillPdfForm({
      ...options,
      templatePath: assertNonEmptyString(options.templatePath, '模板 PDF 路径'),
      dataPath: assertNonEmptyString(options.dataPath, '数据文件路径'),
      outputDir: assertNonEmptyString(options.outputDir, '输出目录')
    });
  });

  ipcMain.handle('pdf-form-extract', async (_event, options: PdfFormExtractOptions) => {
    if (!options || typeof options !== 'object') throw new Error('缺少表单汇总参数');
    return extractPdfFormsToTable({
      inputPaths: Array.isArray(options.inputPaths) ? options.inputPaths : [],
      outputPath: assertNonEmptyString(options.outputPath, '输出路径'),
      format: assertEnum(options.format, ['csv', 'xlsx', 'json'] as const, '汇总格式'),
      escapeFormulaInjection: Boolean(options.escapeFormulaInjection)
    });
  });

  ipcMain.handle('pdf-visual-diff', async (_event, options: PdfVisualDiffOptions) => {
    if (!options || typeof options !== 'object') throw new Error('缺少视觉对比参数');
    return comparePdfsVisually({
      ...options,
      leftPath: assertNonEmptyString(options.leftPath, '左侧 PDF 路径'),
      rightPath: assertNonEmptyString(options.rightPath, '右侧 PDF 路径')
    });
  });

  /* ========== v3.8 阶段 1：PDF 批注提取 / 贝茨编号 / 证件与发票 A4 拼版 ========== */

  ipcMain.handle('pdf-extract-annotations', async (_event, options: ExtractPdfAnnotationsOptions) => {
    if (!options || typeof options !== 'object') throw new Error('缺少批注提取参数');
    return extractPdfAnnotations({
      ...options,
      inputPath: assertNonEmptyString(options.inputPath, 'PDF 路径')
    });
  });

  ipcMain.handle('pdf-bates-numbering', async (_event, options: BatesNumberingOptions) => {
    if (!options || typeof options !== 'object') throw new Error('缺少贝茨编号参数');
    return applyBatesNumbering({
      ...options,
      inputPaths: Array.isArray(options.inputPaths) ? options.inputPaths : [],
      outputDir: assertNonEmptyString(options.outputDir, '输出目录')
    });
  });

  ipcMain.handle('pdf-compose-id-card', async (_event, options: IdCardComposeOptions) => {
    if (!options || typeof options !== 'object') throw new Error('缺少证件拼版参数');
    return composeIdCardToA4({
      ...options,
      frontImagePath: assertNonEmptyString(options.frontImagePath, '证件正面图片路径'),
      outputPath: assertNonEmptyString(options.outputPath, '输出 PDF 路径')
    });
  });

  ipcMain.handle('pdf-compose-receipts', async (_event, options: ReceiptGridOptions) => {
    if (!options || typeof options !== 'object') throw new Error('缺少发票拼版参数');
    return composeReceiptsGridToA4({
      ...options,
      inputPaths: Array.isArray(options.inputPaths) ? options.inputPaths : [],
      outputPath: assertNonEmptyString(options.outputPath, '输出 PDF 路径'),
      perSheet: assertEnum(options.perSheet, [1, 2, 4, 6, 9] as const, '每页票据数')
    });
  });
}
