/**
 * v5.2：扩展工作台工具 IPC 模块（v5.1/v5.2 新增能力统一收敛于此，避免 media-workflow-ipc.ts 膨胀）。
 * 所有既有 IPC channel 零变更；全部入参经运行时校验。
 */
import { ipcMain } from 'electron';
import { applyPdfSeamStamp, PdfSeamStampOptions } from '../../converter/pdf-seam-stamp';
import { buildMarkdownSlidesFile, compileMarkdownSlides, MdSlidesOptions } from '../../converter/md-slides';
import {
  exportTableSummary, summarizeTable, TableSummaryExportFormat, TableSummaryResult
} from '../../converter/table-summary';
import {
  inferSchema, loadStructuredData, SimpleJsonSchema, validateAgainstSchema, validateFilesAgainstSchema
} from '../../converter/schema-validator';
import {
  applyFilenameLintFixes, buildFilenameLintFixPlan, FilenameLintFixItem, lintDirectoryFilenames
} from '../../converter/filename-lint';
import { assertNonEmptyString, assertObject } from './validate';

export function registerWorkbenchIpc(): void {
  /* ========== PDF 骑缝章 ========== */
  ipcMain.handle('pdf-seam-stamp', async (_event, options: PdfSeamStampOptions) => {
    assertObject(options, '骑缝章参数');
    return applyPdfSeamStamp({
      ...options,
      inputPath: assertNonEmptyString(options.inputPath, 'PDF 路径'),
      stampImagePath: assertNonEmptyString(options.stampImagePath, '印章图片路径'),
      outputPath: assertNonEmptyString(options.outputPath, '输出路径')
    });
  });

  /* ========== Markdown 离线单文件幻灯片 ========== */
  ipcMain.handle('md-slides-compile', async (_event, options: MdSlidesOptions) => {
    assertObject(options, '幻灯片参数');
    return compileMarkdownSlides({
      markdown: typeof options.markdown === 'string' ? options.markdown : '',
      title: typeof options.title === 'string' ? options.title : undefined,
      theme: options.theme === 'dark' ? 'dark' : 'light'
    });
  });

  ipcMain.handle('md-slides-build', async (
    _event,
    inputPath: string,
    outputPath: string,
    title?: string,
    theme?: 'light' | 'dark'
  ) => {
    const src = assertNonEmptyString(inputPath, 'Markdown 路径');
    const dst = assertNonEmptyString(outputPath, '输出 HTML 路径');
    const res = buildMarkdownSlidesFile(src, dst, typeof title === 'string' ? title : undefined, theme);
    return res;
  });

  /* ========== 表格分组汇总 ========== */
  ipcMain.handle('table-summary', async (_event, filePath: string, groupBy: string, valueColumn?: string) =>
    summarizeTable(
      assertNonEmptyString(filePath, '表格路径'),
      assertNonEmptyString(groupBy, '分组列'),
      typeof valueColumn === 'string' && valueColumn.trim() ? valueColumn.trim() : undefined
    ));

  ipcMain.handle('table-summary-export', async (
    _event,
    result: TableSummaryResult,
    outputPath: string,
    format: TableSummaryExportFormat
  ) => {
    assertObject(result, '汇总结果');
    const safeFmt: TableSummaryExportFormat = format === 'csv' || format === 'xlsx' ? format : 'md';
    return exportTableSummary(result, assertNonEmptyString(outputPath, '导出路径'), safeFmt);
  });

  /* ========== 轻量 Schema 推断与批量校验 ========== */
  ipcMain.handle('schema-infer', async (_event, samplePath: string) =>
    inferSchema(loadStructuredData(assertNonEmptyString(samplePath, '样本文件路径'))));

  ipcMain.handle('schema-validate', async (_event, targetPath: string, schema: SimpleJsonSchema) => {
    assertObject(schema, 'Schema 对象');
    return validateAgainstSchema(loadStructuredData(assertNonEmptyString(targetPath, '目标文件路径')), schema);
  });

  ipcMain.handle('schema-validate-files', async (_event, filePaths: string[], schema: SimpleJsonSchema) => {
    assertObject(schema, 'Schema 对象');
    return validateFilesAgainstSchema(Array.isArray(filePaths) ? filePaths : [], schema);
  });

  /* ========== 跨平台文件名规范体检与安全修复 ========== */
  ipcMain.handle('filename-lint', async (_event, rootDir: string) =>
    lintDirectoryFilenames(assertNonEmptyString(rootDir, '目录路径')));

  ipcMain.handle('filename-lint-fix-plan', async (_event, rootDir: string) =>
    buildFilenameLintFixPlan(lintDirectoryFilenames(assertNonEmptyString(rootDir, '目录路径'))));

  ipcMain.handle('filename-lint-apply-fix', async (_event, items: FilenameLintFixItem[]) =>
    applyFilenameLintFixes(Array.isArray(items) ? items : []));
}
