/**
 * v3.9 阶段 2：从 convert-ipc.ts 拆出的表格工坊、图片批处理、电子书与跨阶段工作流 IPC 模块。
 * 纯结构重构：所有 IPC channel 名、参数校验与返回值保持零变更。
 */
import { app, ipcMain } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import {
  applyPreflightSafeFixes, formatPreflightHtml, formatPreflightJson, formatPreflightMarkdown,
  PreflightAuditOptions, PreflightExportFormat, PreflightReport, runPreflightAudit
} from '../../converter/preflight-audit';
import {
  BundleConflictPolicy, exportWorkspaceBundle, importWorkspaceBundle, previewWorkspaceBundle
} from '../bundle-service';
import { inspectOfficeMetadata, stripOfficeMetadata } from '../../converter/office-metadata';
import { generatePdfCoverAndToc, PdfCoverTocOptions } from '../../converter/pdf-cover-toc';
import { buildDeliveryPackage, DeliveryPackOptions } from '../../converter/delivery-packager';
import { maskTableColumns, profileTable, TableMaskOptions } from '../../converter/table-privacy';
import { buildImageContactSheet, ContactSheetOptions } from '../../converter/image-contact-sheet';
import { analyzePdf } from '../../converter/pdf-analyzer';
import { mergePdfsSideBySide, PdfSideBySideOptions } from '../../converter/pdf-side-by-side';
import { diffStructuredFiles } from '../../converter/data-diff';
import { cleanTextContent, TextCleanOptions } from '../../converter/text-cleaner';
import { buildStaticSiteZip, StaticSiteOptions } from '../../converter/static-site-builder';
import { generateDirTreeReport } from '../../converter/dir-tree-report';
import {
  cleanTable, inspectTable, mergeTables, splitTable,
  TableCleanOptions, TableMergeOptions, TableSplitOptions
} from '../../converter/table-workbench';
import { ImageBatchOptions, processImageBatch } from '../../converter/image-batch';
import { buildBook, BuildBookOptions } from '../../converter/book-builder';
import {
  deleteWorkflow, executeWorkflow, exportSingleWorkflow, importSingleWorkflow, loadWorkflows, upsertWorkflow
} from '../workflow-store';
import { renderHtmlToPdf } from '../pdf-renderer';
import { IpcContext } from './context';
import { assertNonEmptyString, assertObject } from './validate';

export function registerMediaWorkflowIpc(ctx: IpcContext): void {
  /* ========== v3.6 阶段 2 & 3：离线表格数据工坊与图片批处理 ========== */

  ipcMain.handle('table-inspect', async (_event, inputPath: string, sheetName?: string) =>
    inspectTable(assertNonEmptyString(inputPath, '表格路径'), typeof sheetName === 'string' ? sheetName : undefined));

  ipcMain.handle('table-merge', async (_event, options: TableMergeOptions) => {
    assertObject(options, '表格合并参数');
    return mergeTables({
      ...options,
      inputPaths: Array.isArray(options.inputPaths) ? options.inputPaths : [],
      outputPath: assertNonEmptyString(options.outputPath, '输出路径')
    });
  });

  ipcMain.handle('table-split', async (_event, options: TableSplitOptions) => {
    assertObject(options, '表格拆分参数');
    return splitTable({
      ...options,
      inputPath: assertNonEmptyString(options.inputPath, '表格路径'),
      outputDir: assertNonEmptyString(options.outputDir, '输出目录')
    });
  });

  ipcMain.handle('table-clean', async (_event, options: TableCleanOptions) => {
    assertObject(options, '表格清洗参数');
    return cleanTable({
      ...options,
      inputPath: assertNonEmptyString(options.inputPath, '表格路径'),
      outputPath: assertNonEmptyString(options.outputPath, '输出路径')
    });
  });

  ipcMain.handle('image-batch-process', async (_event, options: ImageBatchOptions) => {
    assertObject(options, '图片批处理参数');
    return processImageBatch({
      ...options,
      inputPaths: Array.isArray(options.inputPaths) ? options.inputPaths : [],
      outputDir: assertNonEmptyString(options.outputDir, '输出目录')
    });
  });

  /* ========== v3.8 阶段 2 & 3：电子书生成器 & 跨阶段工作流 ========== */

  ipcMain.handle('book-build', async (_event, options: BuildBookOptions) => {
    assertObject(options, '电子书参数');
    return buildBook({
      ...options,
      outputPath: assertNonEmptyString(options.outputPath, '输出路径'),
      htmlToPdf: renderHtmlToPdf
    });
  });

  ipcMain.handle('workflows-list', async () => loadWorkflows(app.getPath('userData')));
  ipcMain.handle('workflows-save', async (_event, raw: unknown) => upsertWorkflow(app.getPath('userData'), raw));
  ipcMain.handle('workflows-delete', async (_event, id: string) =>
    deleteWorkflow(app.getPath('userData'), assertNonEmptyString(id, '工作流 ID')));
  ipcMain.handle('workflow-run', async (
    _event, workflowIdOrName: string, inputPaths: string[], outputDir: string
  ) => executeWorkflow({
    userDataDir: app.getPath('userData'),
    workflowIdOrName: assertNonEmptyString(workflowIdOrName, '工作流 ID'),
    inputPaths: Array.isArray(inputPaths) ? inputPaths : [],
    outputDir: assertNonEmptyString(outputDir, '输出目录'),
    converter: ctx.converter
  }));
  ipcMain.handle('workflow-export', async (_event, idOrName: string, outputPath: string) =>
    exportSingleWorkflow(
      app.getPath('userData'),
      assertNonEmptyString(idOrName, '工作流 ID'),
      assertNonEmptyString(outputPath, '导出路径')
    ));
  ipcMain.handle('workflow-import', async (_event, filePath: string) =>
    importSingleWorkflow(app.getPath('userData'), assertNonEmptyString(filePath, '工作流文件路径')));

  /* ========== v4.0：外发前合规体检 & 团队规范包 ========== */

  ipcMain.handle('preflight-audit', async (_event, inputPaths: string[], options?: PreflightAuditOptions) =>
    runPreflightAudit(Array.isArray(inputPaths) ? inputPaths : [], options));

  ipcMain.handle('preflight-export', async (
    _event, report: PreflightReport, format: PreflightExportFormat, outputPath: string
  ) => {
    const out = path.resolve(assertNonEmptyString(outputPath, '导出路径'));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const content = format === 'html'
      ? formatPreflightHtml(report)
      : format === 'json'
        ? formatPreflightJson(report)
        : formatPreflightMarkdown(report);
    fs.writeFileSync(out, content, 'utf-8');
    return out;
  });

  ipcMain.handle('preflight-fix-safe', async (
    _event, inputPaths: string[], outputDir: string
  ) => applyPreflightSafeFixes(Array.isArray(inputPaths) ? inputPaths : [], assertNonEmptyString(outputDir, '输出目录')));

  ipcMain.handle('bundle-export', async (_event, outputPath: string) =>
    exportWorkspaceBundle(app.getPath('userData'), assertNonEmptyString(outputPath, '导出路径')));

  ipcMain.handle('bundle-preview', async (_event, bundlePath: string) =>
    previewWorkspaceBundle(app.getPath('userData'), assertNonEmptyString(bundlePath, '规范包路径')));

  ipcMain.handle('bundle-import', async (_event, bundlePath: string, conflictPolicy?: BundleConflictPolicy) =>
    importWorkspaceBundle(
      app.getPath('userData'),
      assertNonEmptyString(bundlePath, '规范包路径'),
      conflictPolicy ? { conflictPolicy } : undefined
    ));

  /* ========== v4.8 & v4.9：文档/图像/数据/知识库扩展能力 ========== */

  ipcMain.handle('office-meta-inspect', async (_event, filePath: string) =>
    inspectOfficeMetadata(assertNonEmptyString(filePath, '文件路径')));
  ipcMain.handle('office-meta-strip', async (_event, inputPath: string, outputPath: string) =>
    stripOfficeMetadata(assertNonEmptyString(inputPath, '输入路径'), assertNonEmptyString(outputPath, '输出路径')));
  ipcMain.handle('pdf-cover-toc', async (_event, options: PdfCoverTocOptions) =>
    generatePdfCoverAndToc(assertObject(options, '封面与目录参数') as unknown as PdfCoverTocOptions));
  ipcMain.handle('delivery-package', async (_event, options: DeliveryPackOptions) =>
    buildDeliveryPackage(assertObject(options, '交付封包参数') as unknown as DeliveryPackOptions));
  ipcMain.handle('table-privacy-profile', async (_event, filePath: string) =>
    profileTable(assertNonEmptyString(filePath, '表格路径')));
  ipcMain.handle('table-privacy-mask', async (_event, options: TableMaskOptions) =>
    maskTableColumns(assertObject(options, '脱敏参数') as unknown as TableMaskOptions));
  ipcMain.handle('image-contact-sheet', async (_event, options: ContactSheetOptions) =>
    buildImageContactSheet(assertObject(options, '联系表参数') as unknown as ContactSheetOptions));
  ipcMain.handle('pdf-analyze', async (_event, filePath: string) =>
    analyzePdf(assertNonEmptyString(filePath, 'PDF 路径')));
  ipcMain.handle('pdf-side-by-side', async (_event, options: PdfSideBySideOptions) =>
    mergePdfsSideBySide(assertObject(options, '并排对比参数') as unknown as PdfSideBySideOptions));
  ipcMain.handle('data-diff', async (_event, leftPath: string, rightPath: string) =>
    diffStructuredFiles(assertNonEmptyString(leftPath, '左侧文件'), assertNonEmptyString(rightPath, '右侧文件')));
  ipcMain.handle('text-clean', async (_event, content: string, options?: TextCleanOptions) =>
    cleanTextContent(typeof content === 'string' ? content : '', options));
  ipcMain.handle('static-site-build', async (_event, options: StaticSiteOptions) =>
    buildStaticSiteZip(assertObject(options, '知识库参数') as unknown as StaticSiteOptions));
  ipcMain.handle('dir-tree-report', async (_event, rootDir: string) =>
    generateDirTreeReport(assertNonEmptyString(rootDir, '目录路径')));
}
