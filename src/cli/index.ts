#!/usr/bin/env node
import * as os from 'os';
import * as path from 'path';
import { parseArgs } from 'util';
import { FileConverter, SUPPORTED_EXTENSIONS, detectFormat } from '../converter';
import { createAdapterRegistry, getCapabilityTable, getOutputFormats } from '../converter/adapters';
import { analyzeDocuments } from '../converter/doc-stats';
import { diffDocuments } from '../converter/doc-diff';
import { addWatermark, mergePdfs, splitPdf } from '../converter/pdf-tools';
import { normalizePdfPages, STANDARD_PAGE_SIZES, StandardPageSize, PdfCropOptions } from '../converter/pdf-page-box';
import { extractPdfFormsToTable, inspectPdfForm, PdfFormExtractFormat } from '../converter/pdf-form';
import { comparePdfsVisually } from '../converter/pdf-visual-diff';
import { cleanTable, mergeTables, splitTable, TableExportFormat } from '../converter/table-workbench';
import { extractPdfAnnotations } from '../converter/pdf-annotations';
import { applyBatesNumbering } from '../converter/pdf-bates';
import { buildBook, sortChaptersNaturally } from '../converter/book-builder';
import { executeWorkflow, exportSingleWorkflow, importSingleWorkflow, loadWorkflows } from '../main/workflow-store';
import { inspectOfficeMetadata, stripOfficeMetadata } from '../converter/office-metadata';
import { buildDeliveryPackage } from '../converter/delivery-packager';
import { maskTableColumns, profileTable, ColumnMaskStrategy } from '../converter/table-privacy';
import { analyzePdf, formatPdfAnalysisMarkdown } from '../converter/pdf-analyzer';
import { mergePdfsSideBySide } from '../converter/pdf-side-by-side';
import { diffStructuredFiles, formatDataDiffMarkdown } from '../converter/data-diff';
import { buildStaticSiteZip } from '../converter/static-site-builder';
import { formatDirTreeMarkdown, generateDirTreeReport } from '../converter/dir-tree-report';
import { buildMarkdownSlidesFile } from '../converter/md-slides';
import { applyPdfSeamStamp } from '../converter/pdf-seam-stamp';
import { formatTableSummaryMarkdown, summarizeTable } from '../converter/table-summary';
import { inferSchema, loadStructuredData, validateAgainstSchema } from '../converter/schema-validator';
import { lintDirectoryFilenames } from '../converter/filename-lint';
import {
  applyPreflightSafeFixes,
  formatPreflightHtml,
  formatPreflightJson,
  formatPreflightMarkdown,
  PreflightProfileId,
  runPreflightAudit
} from '../converter/preflight-audit';
import {
  BundleConflictPolicy,
  exportWorkspaceBundle,
  importWorkspaceBundle,
  previewWorkspaceBundle
} from '../main/bundle-service';
import { runMailMerge, MailMergeTargetFormat, MAIL_MERGE_TARGET_FORMATS } from '../converter/mail-merge';
import { searchDocuments } from '../converter/doc-search';
import { compressPdf } from '../converter/pdf-compressor';
import { ConversionOptions, ConversionPreset, FileFormat, PdfWatermarkOptions } from '../types';
import { listPresets } from '../main/preset-store';
import { scanFolder } from '../main/folder-scanner';
import { runMcpStdio } from '../main/mcp-server';
import { loadSettings } from '../main/settings-store';
import { loadProjects, planProjectBuild, resolveProjectOptions, summarizeBuild } from '../main/project-store';

export interface CliRunOptions {
  userDataDir?: string;
  stderr?: (message: string) => void;
}

export interface CliRunResult {
  exitCode: 0 | 1 | 2;
  stdout: string;
}

/** 单一事实来源：动态输出格式，消除硬编码格式表（覆盖 v3.1 全部扩展格式） */
export function dynamicTargetFormats(): FileFormat[] {
  return getOutputFormats(createAdapterRegistry());
}

/** 与 Electron app.getPath('userData') 一致，便于 CLI 复用桌面端预设 */
export function defaultUserDataDir(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'file-convert-desk');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'file-convert-desk');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'file-convert-desk');
}

function optionsFromPreset(preset: ConversionPreset | undefined, target: FileFormat): Partial<ConversionOptions> {
  if (!preset) return {};
  return { ...preset.options, targetFormat: preset.targetFormat || target };
}

function parseTargetFormat(value: string | undefined): FileFormat | undefined {
  const formats = dynamicTargetFormats();
  return value && formats.includes(value as FileFormat) ? value as FileFormat : undefined;
}

/**
 * 执行 CLI 命令，返回退出码与应输出到 stdout 的文本。
 * 进度与错误日志通过 stderr 回调输出，--json 模式下 stdout 只含合法 JSON。
 */
export async function runCli(argv: string[], options: CliRunOptions = {}): Promise<CliRunResult> {
  const userDataDir = options.userDataDir || defaultUserDataDir();
  const log = options.stderr || (() => {});
  const [command, ...rest] = argv;
  const converter = new FileConverter();

  // v3.3 阶段 3：fcd mcp——标准换行分隔 JSON-RPC 2.0 stdio 服务（默认关闭 + 白名单保护）
  if (command === 'mcp') {
    const code = await runMcpStdio({
      userDataDir,
      isEnabled: () => loadSettings(userDataDir).mcpConfig.enabled === true,
      getAllowedDirs: () => loadSettings(userDataDir).mcpConfig.allowedDirs || []
    });
    return { exitCode: code === 0 ? 0 : 1, stdout: '' };
  }

  try {
    const parsed = parseArgs({
      args: rest,
      options: {
        target: { type: 'string', short: 't' },
        output: { type: 'string', short: 'o' },
        preset: { type: 'string' },
        'page-ranges': { type: 'string' },
        orientation: { type: 'string' },
        recursive: { type: 'boolean', default: true },
        concurrency: { type: 'string' },
        force: { type: 'boolean', default: false },
        text: { type: 'string' },
        'font-size': { type: 'string' },
        opacity: { type: 'string' },
        color: { type: 'string' },
        rotation: { type: 'string' },
        mode: { type: 'string' },
        data: { type: 'string' },
        'name-template': { type: 'string' },
        zip: { type: 'boolean', default: false },
        query: { type: 'string' },
        regex: { type: 'boolean', default: false },
        'ignore-case': { type: 'boolean', default: false },
        ext: { type: 'string' },
        'auto-bookmarks': { type: 'boolean', default: false },
        size: { type: 'string' },
        crop: { type: 'string' },
        'auto-orientation': { type: 'boolean', default: false },
        sheet: { type: 'string' },
        'row-range': { type: 'string' },
        'max-rows': { type: 'string' },
        tolerance: { type: 'string' },
        column: { type: 'string' },
        'rows-per-file': { type: 'string' },
        dedupe: { type: 'string' },
        'escape-formula': { type: 'boolean', default: false },
        title: { type: 'string' },
        author: { type: 'string' },
        prefix: { type: 'string' },
        digits: { type: 'string' },
        'start-number': { type: 'string' },
        'fail-on': { type: 'string' },
        format: { type: 'string' },
        'profile': { type: 'string' },
        keywords: { type: 'string' },
        'fix-dir': { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        conflict: { type: 'string' },
        stamp: { type: 'string' },
        edge: { type: 'string' },
        'skip-first': { type: 'boolean', default: false },
        'skip-last': { type: 'boolean', default: false },
        height: { type: 'string' },
        json: { type: 'boolean', default: false }
      },
      allowPositionals: true
    });
    const { values, positionals } = parsed;
    const json = values.json === true;
    const fail = (message: string, exitCode: 0 | 1 | 2 = 1): CliRunResult => ({
      exitCode,
      stdout: json ? JSON.stringify({ error: message }) : `错误：${message}`
    });
    const emit = (payload: unknown, text: string): CliRunResult => ({
      exitCode: 0,
      stdout: json ? JSON.stringify(payload) : text
    });

    /* ========== v3.4 阶段 1：动态能力矩阵与文档/PDF/项目子命令 ========== */

    if (command === 'formats') {
      const outputFormats = dynamicTargetFormats();
      const capabilityTable = getCapabilityTable(createAdapterRegistry());
      return emit(
        { inputFormats: converter.getInputFormats(), outputFormats, capabilityTable },
        [
          `输入格式 (${converter.getInputFormats().length})：${converter.getInputFormats().join(', ')}`,
          `输出格式 (${outputFormats.length})：${outputFormats.join(', ')}`,
          ...Object.entries(capabilityTable).map(([k, v]) => `${k} → ${(v || []).join(', ')}`)
        ].join('\n')
      );
    }

    if (command === 'stats') {
      const input = positionals[0];
      if (!input) return fail('请提供要统计的文件路径');
      const summary = await analyzeDocuments([input]);
      const item = summary.items[0];
      return emit(
        { item, totals: summary.totals },
        item ? `${item.fileName}\t总字数 ${item.stats.totalWordCount}\t中文 ${item.stats.cjkChars}\t英文 ${item.stats.englishWords}\t阅读 ${item.stats.estimatedMinutes} 分钟` : '无法统计该文件'
      );
    }

    if (command === 'diff') {
      const [left, right] = positionals;
      if (!left || !right) return fail('请提供左右两份文件路径：fcd diff <left> <right>');
      const result = await diffDocuments(left, right);
      return emit(
        { summary: result.summary, truncated: result.truncated, leftLineCount: result.leftLineCount, rightLineCount: result.rightLineCount, lines: result.lines.slice(0, 50) },
        `新增 ${result.summary.addedLines} / 删除 ${result.summary.removedLines} / 修改 ${result.summary.modifiedLines} / 相同 ${result.summary.unchangedLines}`
      );
    }

    if (command === 'project') {
      const action = positionals[0];
      const projects = loadProjects(userDataDir);
      if (action === 'list') {
        return emit(
          { projects },
          projects.map(p => `${p.id}\t${p.name}\t${p.outputDir}\t${p.presetId}`).join('\n') || '（暂无项目）'
        );
      }
      if (action === 'run') {
        const key = positionals[1];
        if (!key) return fail('请提供项目 ID 或名称：fcd project run <id-or-name> [--force]');
        const project = projects.find(p => p.id === key || p.name === key);
        if (!project) return fail(`找不到项目：${key}`);
        const plan = planProjectBuild(project, values.force === true);
        const presetOptions = resolveProjectOptions(project, listPresets(userDataDir));
        const results: { inputPath: string; success: boolean; outputPath?: string; error?: string }[] = [];
        for (const inputPath of plan.toBuild) {
          log(`构建：${inputPath}`);
          try {
            const result = await converter.convert(inputPath, presetOptions, progress => log(`  ${progress.progress}% ${progress.message || ''}`));
            results.push({ inputPath, success: result.success, outputPath: result.outputPath, error: result.error });
            log(result.success ? `完成：${result.outputPath}` : `失败：${result.error}`);
          } catch (error) {
            results.push({ inputPath, success: false, error: error instanceof Error ? error.message : String(error) });
          }
        }
        const summary = summarizeBuild(plan, results);
        return {
          exitCode: summary.failed === 0 ? 0 : summary.converted === 0 ? 1 : 2,
          stdout: json ? JSON.stringify({ project, summary }) : `项目 ${project.name}：成功 ${summary.converted} / 跳过 ${summary.skipped} / 失败 ${summary.failed}`
        };
      }
      return fail('未知子命令，可用：fcd project list / run');
    }

    if (command === 'pdf') {
      const action = positionals[0];
      if (action === 'merge') {
        const inputs = positionals.slice(1);
        const output = values.output;
        if (inputs.length < 2 || !output) return fail('用法：fcd pdf merge <a.pdf> <b.pdf> ... -o <output.pdf>');
        const autoBookmarks = values['auto-bookmarks'] === true;
        const result = await mergePdfs(inputs, output, autoBookmarks ? { autoBookmarks: true } : undefined);
        return emit({ outputPath: result, count: inputs.length, autoBookmarks }, result);
      }
      if (action === 'split') {
        const input = positionals[1];
        const pageRanges = values['page-ranges'];
        const output = values.output;
        if (!input || !pageRanges || !output) return fail('用法：fcd pdf split <input.pdf> --page-ranges <1-3,5> -o <outputDir>');
        const mode = values.mode === 'split-multiple' ? 'split-multiple' : 'extract-single';
        const outputs = await splitPdf(input, pageRanges, output, mode);
        return emit({ outputs }, outputs.join('\n'));
      }
      if (action === 'compress') {
        const input = positionals[1];
        const output = values.output;
        if (!input || !output) return fail('用法：fcd pdf compress <input.pdf> -o <output.pdf> [--preset light|balanced|extreme]');
        const preset = values.preset === 'light' || values.preset === 'extreme' ? values.preset : 'balanced';
        const result = await compressPdf({ inputPath: input, outputPath: output, preset });
        return emit(result, `${result.outputPath} (${result.originalSize} → ${result.compressedSize} bytes)`);
      }
      if (action === 'watermark') {
        const input = positionals[1];
        const output = values.output;
        const text = values.text;
        if (!input || !output || !text) return fail('用法：fcd pdf watermark <input.pdf> -o <output.pdf> --text <水印文字>');
        const watermark: PdfWatermarkOptions = {
          text,
          fontSize: Math.max(8, Math.min(120, Number(values['font-size']) || 36)),
          opacity: Math.max(0.05, Math.min(1, Number(values.opacity) || 0.25)),
          color: values.color || '#808080',
          rotate: Number(values.rotation) || -45
        };
        const result = await addWatermark(input, output, watermark);
        return emit({ outputPath: result }, result);
      }
      if (action === 'normalize') {
        const input = positionals[1];
        const output = values.output;
        if (!input || !output) {
          return fail('用法：fcd pdf normalize <input.pdf> -o <output.pdf> [--size A4] [--crop 10,10,10,10]');
        }
        const rawSize = typeof values.size === 'string' ? values.size.trim() : '';
        if (rawSize && !(rawSize in STANDARD_PAGE_SIZES)) {
          return fail(`不支持的纸张尺寸：${rawSize}（可选 ${Object.keys(STANDARD_PAGE_SIZES).join('/')}）`);
        }
        let crop: PdfCropOptions | undefined;
        if (typeof values.crop === 'string' && values.crop.trim()) {
          const parts = values.crop.split(',').map(part => Number(part.trim()));
          if (parts.length !== 4 || parts.some(num => !Number.isFinite(num) || num < 0)) {
            return fail('--crop 格式应为上,右,下,左 四个非负数字（毫米），如 10,10,10,10');
          }
          crop = { unit: 'mm', top: parts[0], right: parts[1], bottom: parts[2], left: parts[3], applyTo: 'all' };
        }
        const targetSize = (rawSize || (!crop ? 'A4' : undefined)) as StandardPageSize | undefined;
        const result = await normalizePdfPages(input, output, {
          targetSize,
          autoOrientation: values['auto-orientation'] === true,
          crop
        });
        return emit({ outputPath: result, targetSize: targetSize || null, crop: crop || null }, result);
      }
      if (action === 'form') {
        const formAction = positionals[1];
        if (formAction === 'inspect') {
          const input = positionals[2];
          if (!input) return fail('用法：fcd pdf form inspect <file.pdf> [--json]');
          const result = await inspectPdfForm(input);
          return emit(result, result.fields.map(f => `${f.name}\t${f.kind}\t${String(f.value)}`).join('\n') || '（无 AcroForm 字段）');
        }
        if (formAction === 'extract') {
          const inputs = positionals.slice(2);
          const output = values.output;
          const fmt = (values.target || 'xlsx').toLowerCase() as PdfFormExtractFormat;
          if (inputs.length === 0 || !output || !['csv', 'xlsx', 'json'].includes(fmt)) {
            return fail('用法：fcd pdf form extract <files...> -o <out> [-t csv|xlsx|json] [--escape-formula] [--json]');
          }
          const result = await extractPdfFormsToTable({
            inputPaths: inputs,
            outputPath: output,
            format: fmt,
            escapeFormulaInjection: values['escape-formula'] === true
          });
          return emit(result, `已汇总 ${result.fileCount} 份表单 → ${result.outputPath}`);
        }
        return fail('未知子命令，可用：fcd pdf form inspect|extract');
      }
      if (action === 'visual-diff') {
        const [left, right] = [positionals[1], positionals[2]];
        if (!left || !right) {
          return fail('用法：fcd pdf visual-diff <left.pdf> <right.pdf> [-o report.pdf] [--tolerance 24] [--json]');
        }
        const tol = Number(values.tolerance);
        const result = await comparePdfsVisually({
          leftPath: left,
          rightPath: right,
          pageRanges: values['page-ranges'],
          tolerance: Number.isFinite(tol) ? tol : undefined,
          outputPdfPath: values.output,
          onlyChangedPages: true
        });
        return emit(result, `共对比 ${result.comparedPages} 页，${result.changedPageCount} 页存在视觉差异`);
      }
      if (action === 'annotations') {
        const input = positionals[1];
        if (!input) return fail('用法：fcd pdf annotations <file.pdf> [-o notes.md] [-t md|csv|json] [--json]');
        const rawFmt = (values.target || (values.output?.toLowerCase().endsWith('.csv') ? 'csv' : values.output?.toLowerCase().endsWith('.json') ? 'json' : 'md')).toLowerCase();
        const fmt = ['md', 'csv', 'json'].includes(rawFmt) ? (rawFmt as 'md' | 'csv' | 'json') : 'md';
        const result = await extractPdfAnnotations({
          inputPath: input,
          pageRanges: values['page-ranges'],
          outputPath: values.output,
          format: fmt
        });
        return emit(result, `已提取 ${result.annotations.length} 条批注/链接（共 ${result.totalPages} 页）`);
      }
      if (action === 'bates') {
        const inputs = positionals.slice(1);
        const output = values.output;
        if (inputs.length === 0 || !output) {
          return fail('用法：fcd pdf bates <files...> -o <dir> [--prefix DOC-] [--digits 6] [--start-number 1] [--json]');
        }
        const digits = Number(values.digits);
        const startNumber = Number(values['start-number']);
        const result = await applyBatesNumbering({
          inputPaths: inputs,
          outputDir: output,
          prefix: typeof values.prefix === 'string' ? values.prefix : undefined,
          digits: Number.isFinite(digits) ? digits : undefined,
          startNumber: Number.isFinite(startNumber) ? startNumber : undefined
        });
        return emit(result, `已编号 ${result.files.length} 份文件（共 ${result.totalNumberedPages} 页）→ ${result.outputDir}`);
      }
      if (action === 'seam-stamp') {
        const input = positionals[1];
        const stamp = typeof values.stamp === 'string' ? values.stamp : '';
        const output = values.output;
        if (!input || !stamp || !output) {
          return fail('用法：fcd pdf seam-stamp <input.pdf> --stamp <stamp.png|jpg> -o <out.pdf> [--edge right|left] [--skip-first] [--skip-last] [--height 110] [--opacity 0.85] [--json]');
        }
        const heightNum = Number(values.height);
        const opacityNum = Number(values.opacity);
        const res = await applyPdfSeamStamp({
          inputPath: input,
          stampImagePath: stamp,
          outputPath: output,
          edge: values.edge === 'left' ? 'left' : 'right',
          skipFirstPage: values['skip-first'] === true,
          skipLastPage: values['skip-last'] === true,
          stampHeightPt: Number.isFinite(heightNum) && heightNum > 0 ? heightNum : undefined,
          opacity: Number.isFinite(opacityNum) && opacityNum > 0 ? opacityNum : undefined
        });
        return emit(res, `已加盖骑缝章（${res.stampedPages}/${res.totalPages} 页）→ ${res.outputPath}`);
      }
      return fail('未知子命令，可用：fcd pdf merge|split|compress|watermark|normalize|form|visual-diff|annotations|bates|seam-stamp');
    }

    /* ========== v3.9 阶段 1：book 与 workflow 子命令 ========== */

    if (command === 'book') {
      const inputs = positionals;
      const output = values.output;
      const title = typeof values.title === 'string' ? values.title.trim() : '';
      if (inputs.length === 0 || !output || !title) {
        return fail('用法：fcd book <chapters...> -o <out.epub> --title "书名" [--author "作者"] [--json]');
      }
      const ordered = sortChaptersNaturally(inputs);
      const result = await buildBook({
        chapters: ordered.map(filePath => ({ filePath })),
        metadata: { title, author: typeof values.author === 'string' ? values.author : undefined },
        format: 'epub',
        outputPath: output
      });
      return emit(result, `已生成电子书（${result.chapterCount} 章）：${result.outputPath}`);
    }

    if (command === 'workflow') {
      const sub = positionals[0];
      if (sub === 'list') {
        const list = loadWorkflows(userDataDir);
        return emit(list, list.map(w => `${w.id}\t${w.name}\t${w.presetId}`).join('\n') || '（暂无工作流）');
      }
      if (sub === 'export') {
        const wfId = positionals[1];
        if (!wfId || !values.output) return fail('用法：fcd workflow export <id-or-name> -o <file.fcd-workflow.json> [--json]');
        const wf = exportSingleWorkflow(userDataDir, wfId, values.output);
        return emit(wf, `已导出工作流：${path.resolve(values.output)}`);
      }
      if (sub === 'import') {
        const filePath = positionals[1];
        if (!filePath) return fail('用法：fcd workflow import <file.fcd-workflow.json> [--json]');
        const wf = importSingleWorkflow(userDataDir, filePath);
        return emit(wf, `已导入工作流：${wf.name}（${wf.id}）`);
      }
      if (sub === 'run') {
        const wfId = positionals[1];
        const inputs = positionals.slice(2);
        const output = values.output;
        if (!wfId || inputs.length === 0 || !output) {
          return fail('用法：fcd workflow run <id-or-name> <files...> -o <dir> [--json]');
        }
        const result = await executeWorkflow({
          userDataDir,
          workflowIdOrName: wfId,
          inputPaths: inputs,
          outputDir: output,
          converter
        });
        return emit(result, `工作流 ${result.workflowName}：转换 ${result.converted.length}，错误 ${result.errors.length}`);
      }
      return fail('未知子命令，可用：fcd workflow list / run');
    }

    /* ========== v3.6 阶段 4：table 子命令（离线表格工坊） ========== */

    if (command === 'table') {
      const sub = positionals[0];
      if (sub === 'merge') {
        const inputs = positionals.slice(1);
        const output = values.output;
        const mode = values.mode === 'multi-sheet' ? 'multi-sheet' : 'vertical';
        if (inputs.length < 2 || !output) {
          return fail('用法：fcd table merge <file1> <file2...> -o <out> [--mode vertical|multi-sheet] [--json]');
        }
        const result = await mergeTables({
          inputPaths: inputs,
          mode,
          outputPath: output,
          includeSourceColumn: true,
          escapeFormulaInjection: values['escape-formula'] === true
        });
        return emit(result, `已合并 ${result.fileCount} 个表格（共 ${result.totalRows} 行）→ ${result.outputPath}`);
      }
      if (sub === 'split') {
        const input = positionals[1];
        const output = values.output;
        if (!input || !output) {
          return fail('用法：fcd table split <file> -o <dir> [--column NAME | --rows-per-file N] [--zip] [--json]');
        }
        const byCol = typeof values.column === 'string' && values.column.trim().length > 0;
        const rowsPerFile = Number(values['rows-per-file']);
        const result = await splitTable({
          inputPath: input,
          mode: byCol ? 'by-column' : 'by-rows',
          columnName: byCol ? values.column!.trim() : undefined,
          rowsPerFile: !byCol && Number.isFinite(rowsPerFile) && rowsPerFile > 0 ? rowsPerFile : 5000,
          outputDir: output,
          format: (values.target as TableExportFormat) || 'xlsx',
          packAsZip: values.zip === true,
          escapeFormulaInjection: values['escape-formula'] === true
        });
        return emit(result, `已拆分为 ${result.fileCount} 个文件 → ${result.zipPath || result.outputDir}`);
      }
      if (sub === 'clean') {
        const input = positionals[1];
        const output = values.output;
        if (!input || !output) {
          return fail('用法：fcd table clean <file> -o <out> [--dedupe col1,col2] [-t xlsx|csv-utf8-bom|csv-utf8|tsv|json] [--json]');
        }
        const dedupeColumns = typeof values.dedupe === 'string'
          ? values.dedupe.split(',').map(s => s.trim()).filter(Boolean)
          : undefined;
        const result = await cleanTable({
          inputPath: input,
          outputPath: output,
          format: (values.target as TableExportFormat) || (output.toLowerCase().endsWith('.csv') ? 'csv-utf8-bom' : 'xlsx'),
          dedupeColumns,
          removeEmptyRows: true,
          trimWhitespace: true,
          escapeFormulaInjection: values['escape-formula'] === true
        });
        return emit(result, `清洗完成：${result.inputRows} → ${result.outputRows} 行（去重 ${result.removedDuplicates}）→ ${result.outputPath}`);
      }
      return fail('未知子命令，可用：fcd table merge|split|clean');
    }

    /* ========== v3.5 阶段 4：mail-merge / search 子命令 ========== */

    if (command === 'mail-merge') {
      const template = positionals[0];
      const data = values.data;
      const output = values.output;
      const rawTarget = typeof values.target === 'string' ? values.target.toLowerCase() : '';
      if (!template || !data || !output || !MAIL_MERGE_TARGET_FORMATS.includes(rawTarget as MailMergeTargetFormat)) {
        return fail(`用法：fcd mail-merge <template> --data <file> -t ${MAIL_MERGE_TARGET_FORMATS.join('|')} -o <dir> [--name-template ...] [--zip] [--json]`);
      }
      const maxRows = Number(values['max-rows']);
      const result = await runMailMerge({
        templatePath: template,
        dataPath: data,
        sheetName: typeof values.sheet === 'string' && values.sheet.trim() ? values.sheet.trim() : undefined,
        rowRange: typeof values['row-range'] === 'string' && values['row-range'].trim() ? values['row-range'].trim() : undefined,
        targetFormat: rawTarget as MailMergeTargetFormat,
        outputDir: output,
        nameTemplate: typeof values['name-template'] === 'string' ? values['name-template'] : undefined,
        packAsZip: values.zip === true,
        maxRows: Number.isFinite(maxRows) && maxRows >= 1 ? Math.floor(maxRows) : undefined
      });
      const outputTarget = result.zipPath || result.outputDir;
      return emit(
        result,
        `已生成 ${result.generated} 个文件${result.truncated ? `（已截断至前 ${result.generated} 行）` : ''}：${outputTarget}`
      );
    }

    if (command === 'search') {
      const input = positionals[0];
      const query = typeof values.query === 'string' ? values.query : '';
      if (!input || !query) {
        return fail('用法：fcd search <path> --query <text> [--regex] [--ignore-case] [--ext pdf,docx] [--json]');
      }
      const extensions = typeof values.ext === 'string'
        ? values.ext.split(/[,\s]+/).map(item => item.trim()).filter(Boolean)
        : undefined;
      const result = await searchDocuments({
        inputPaths: [input],
        query,
        isRegex: values.regex === true,
        ignoreCase: values['ignore-case'] === true,
        extensions: extensions && extensions.length > 0 ? extensions : undefined
      });
      const lines: string[] = [];
      for (const file of result.files) {
        for (const hit of file.hits) {
          lines.push(`${file.filePath}\t${hit.location}\t${hit.snippet.replace(/\r?\n/g, ' ')}`);
        }
      }
      if (lines.length === 0) lines.push('未找到匹配结果');
      lines.push(`共命中 ${result.totalHits} 处（${result.hitFiles} 个文件），已扫描 ${result.searchedFiles}/${result.totalFiles} 个文件`);
      return emit(result, lines.join('\n'));
    }

    if (command === 'presets') {
      if (positionals[0] !== 'list') return fail('未知子命令，可用：fcd presets list');
      const presets = listPresets(userDataDir);
      return emit(
        presets,
        presets.map(p => `${p.id}\t${p.name}\t${p.targetFormat}`).join('\n') || '（暂无预设）'
      );
    }

    // v5.1：fcd slides <input.md> -o <out.html> [--title NAME] [--json]
    if (command === 'slides') {
      const input = positionals[0];
      if (!input || !values.output) return fail('用法：fcd slides <input.md> -o <out.html> [--title NAME] [--json]');
      const res = buildMarkdownSlidesFile(input, values.output, values.title);
      return emit(res, `已生成离线幻灯片：${res.outputPath}（${res.slideCount} 页）`);
    }

    // v5.1：fcd table-summary <file> --column GROUP [--query VALUE_COL] [--json]
    if (command === 'table-summary') {
      const filePath = positionals[0];
      if (!filePath || !values.column) return fail('用法：fcd table-summary <file> --column GROUP [--query VALUE_COL] [--json]');
      const res = summarizeTable(filePath, values.column, values.query);
      return emit(res, formatTableSummaryMarkdown(res));
    }

    // v5.1：fcd schema-infer <sample.json|yaml> [--json]
    if (command === 'schema-infer') {
      const filePath = positionals[0];
      if (!filePath) return fail('用法：fcd schema-infer <sample.json|yaml> [--json]');
      const schema = inferSchema(loadStructuredData(filePath));
      return emit(schema, JSON.stringify(schema, null, 2));
    }

    // v5.1：fcd schema-validate <sample> <target> [--json]
    if (command === 'schema-validate') {
      const [samplePath, targetPath] = positionals;
      if (!samplePath || !targetPath) return fail('用法：fcd schema-validate <sample> <target> [--json]');
      const schema = inferSchema(loadStructuredData(samplePath));
      const res = validateAgainstSchema(loadStructuredData(targetPath), schema);
      return { exitCode: res.valid ? 0 : 2, stdout: json ? JSON.stringify(res) : (res.valid ? '校验通过' : res.issues.map(i => `${i.path}: ${i.message}`).join('\n')) };
    }

    // v5.1：fcd filename-lint <dir> [--json]
    if (command === 'filename-lint') {
      const dir = positionals[0];
      if (!dir) return fail('用法：fcd filename-lint <dir> [--json]');
      const res = lintDirectoryFilenames(dir);
      return { exitCode: res.issueCount === 0 ? 0 : 2, stdout: json ? JSON.stringify(res) : (res.issueCount === 0 ? '命名规范体检通过' : res.issues.map(i => `[${i.code}] ${i.fileName}: ${i.message}`).join('\n')) };
    }

    // v4.9：fcd pdf-analyze <file> [--json]
    if (command === 'pdf-analyze') {
      const filePath = positionals[0];
      if (!filePath) return fail('用法：fcd pdf-analyze <file.pdf> [--json]');
      const report = await analyzePdf(filePath);
      return emit(report, formatPdfAnalysisMarkdown(report));
    }

    // v4.9：fcd pdf-side-by-side <left.pdf> <right.pdf> -o <out.pdf> [--json]
    if (command === 'pdf-side-by-side') {
      const [leftPath, rightPath] = positionals;
      if (!leftPath || !rightPath || !values.output) {
        return fail('用法：fcd pdf-side-by-side <left.pdf> <right.pdf> -o <out.pdf> [--json]');
      }
      const res = await mergePdfsSideBySide({ leftPath, rightPath, outputPath: values.output });
      return emit(res, `已合成并排对照 PDF：${res.outputPath}（${res.outputPages} 页）`);
    }

    // v4.9：fcd data-diff <left> <right> [--json]
    if (command === 'data-diff') {
      const [leftPath, rightPath] = positionals;
      if (!leftPath || !rightPath) return fail('用法：fcd data-diff <left> <right> [--json]');
      const res = diffStructuredFiles(leftPath, rightPath);
      return emit(res, formatDataDiffMarkdown(res));
    }

    // v4.9：fcd site-build <files...> -o <kb.zip> [--title NAME] [--json]
    if (command === 'site-build') {
      if (positionals.length === 0 || !values.output) {
        return fail('用法：fcd site-build <files...> -o <kb.zip> [--title NAME] [--json]');
      }
      const res = await buildStaticSiteZip({
        inputPaths: positionals,
        outputZipPath: values.output,
        siteTitle: values.title
      });
      return emit(res, `已打包离线知识库：${res.outputZipPath}（${res.pageCount} 页）`);
    }

    // v4.9：fcd dir-report <dir> [--json]
    if (command === 'dir-report') {
      const dir = positionals[0];
      if (!dir) return fail('用法：fcd dir-report <dir> [--json]');
      const report = generateDirTreeReport(dir);
      return emit(report, formatDirTreeMarkdown(report));
    }

    // v4.8：fcd meta inspect <file> | strip <file> -o <outFile> [--json]
    if (command === 'meta') {
      const sub = positionals[0];
      const filePath = positionals[1];
      if (!filePath) return fail('用法：fcd meta inspect <file> | strip <file> -o <outFile> [--json]');
      if (sub === 'inspect') {
        const info = await inspectOfficeMetadata(filePath);
        return emit(info, `${info.filePath}\n字段：${info.populatedFields.join(', ') || '（无）'}`);
      }
      if (sub === 'strip') {
        if (!values.output) return fail('请通过 -o 指定输出副本路径');
        const res = await stripOfficeMetadata(filePath, values.output);
        return emit(res, `已清空 ${res.removedFields.length} 项元数据 → ${res.outputPath}`);
      }
      return fail('用法：fcd meta inspect <file> | strip <file> -o <outFile>');
    }

    // v4.8：fcd package <files...> -o <out.zip> [--title NAME] [--json]
    if (command === 'package') {
      if (positionals.length === 0 || !values.output) {
        return fail('用法：fcd package <files...> -o <out.zip> [--title NAME] [--json]');
      }
      const res = await buildDeliveryPackage({
        inputPaths: positionals,
        outputZipPath: values.output,
        packageName: values.title
      });
      return emit(res, `已生成交付封包：${res.outputZipPath}（${res.manifest.fileCount} 个文件）`);
    }

    // v4.8：fcd table-privacy profile <file> | mask <file> -o <out> --column col:strategy,... [--json]
    if (command === 'table-privacy') {
      const sub = positionals[0];
      const filePath = positionals[1];
      if (!filePath) return fail('用法：fcd table-privacy profile <file> | mask <file> -o <out> --column col:strategy,...');
      if (sub === 'profile') {
        const res = profileTable(filePath);
        return emit(res, res.columns.map(c => `${c.name}\t${c.inferredType}\tnull=${c.nullCount}\tunique=${c.uniqueCount}`).join('\n'));
      }
      if (sub === 'mask') {
        if (!values.output || !values.column) return fail('请指定 -o 输出路径与 --column col:strategy');
        const rules: Record<string, ColumnMaskStrategy> = {};
        for (const pair of values.column.split(',')) {
          const [col, strat] = pair.split(':').map(s => s.trim());
          if (col && strat) rules[col] = strat as ColumnMaskStrategy;
        }
        const res = maskTableColumns({ inputPath: filePath, outputPath: values.output, rules });
        return emit(res, `已完成列级脱敏 → ${res.outputPath}`);
      }
      return fail('用法：fcd table-privacy profile <file> | mask <file> -o <out> --column col:strategy,...');
    }

    // v4.7：fcd preflight <files-or-dirs...> [--profile general|legal|finance|dev-secrets] [--keywords a,b] [--fix-dir DIR] [--format md|html|json] [--fail-on high|medium] [--output PATH] [--json]
    if (command === 'preflight') {
      if (positionals.length === 0) return fail('请提供待体检文件或目录路径');
      const fsMod = await import('fs');
      const targets: string[] = [];
      for (const rawPath of positionals) {
        if (fsMod.existsSync(rawPath) && fsMod.statSync(rawPath).isDirectory()) {
          const scanned = scanFolder(rawPath, 500);
          targets.push(...scanned.files);
        } else {
          targets.push(rawPath);
        }
      }
      const profileId = (['general', 'legal', 'finance', 'dev-secrets'].includes(String(values.profile))
        ? values.profile
        : 'general') as PreflightProfileId;
      const customKeywords = typeof values.keywords === 'string'
        ? values.keywords.split(/[,，]/).map(s => s.trim()).filter(Boolean)
        : [];
      const report = await runPreflightAudit(targets, { profile: profileId, customKeywords });
      if (typeof values['fix-dir'] === 'string' && values['fix-dir'].trim()) {
        const fixRes = await applyPreflightSafeFixes(targets, values['fix-dir'].trim());
        const fixExit: 0 | 1 | 2 = fixRes.errors.length > 0 && fixRes.fixedFiles.length === 0 ? 1 : 0;
        return {
          exitCode: fixExit,
          stdout: json
            ? JSON.stringify({ report, fix: fixRes })
            : `${formatPreflightMarkdown(report)}\n\n已修复 ${fixRes.fixedFiles.length} 个文件 → ${fixRes.outputDir}${fixRes.errors.length > 0 ? `\n错误：${fixRes.errors.join('；')}` : ''}`
        };
      }
      const failOn = values['fail-on'];
      const shouldFail =
        (failOn === 'high' && report.highCount > 0) ||
        (failOn === 'medium' && (report.highCount > 0 || report.mediumCount > 0));
      const fmt = values.format === 'html' ? 'html' : values.format === 'json' ? 'json' : 'md';
      const formatted = fmt === 'html'
        ? formatPreflightHtml(report)
        : fmt === 'json'
          ? formatPreflightJson(report)
          : formatPreflightMarkdown(report);
      if (values.output) {
        const fsMod = await import('fs');
        const out = path.resolve(values.output);
        fsMod.mkdirSync(path.dirname(out), { recursive: true });
        fsMod.writeFileSync(out, formatted, 'utf-8');
      }
      const exitCode: 0 | 1 | 2 = shouldFail ? 2 : 0;
      return {
        exitCode,
        stdout: json
          ? JSON.stringify(report)
          : formatted
      };
    }

    // v4.1 阶段 3：fcd bundle export <outPath> | import <bundlePath> [--dry-run] [--conflict overwrite|skip|rename] [--json]
    if (command === 'bundle') {
      const sub = positionals[0];
      const filePath = positionals[1];
      if (!filePath) return fail('用法：fcd bundle export <outPath> | import <bundlePath> [--dry-run] [--conflict overwrite|skip|rename]');
      if (sub === 'export') {
        const bundle = exportWorkspaceBundle(userDataDir, filePath);
        return emit(bundle, `已导出团队规范包：${path.resolve(filePath)}`);
      }
      if (sub === 'import') {
        if (values['dry-run']) {
          const preview = previewWorkspaceBundle(userDataDir, filePath);
          return emit(preview, `预览：新增预设 ${preview.newPresets.length} / 冲突 ${preview.conflictPresets.length}，新增 Recipe ${preview.newRecipes.length} / 冲突 ${preview.conflictRecipes.length}，新增工作流 ${preview.newWorkflows.length} / 冲突 ${preview.conflictWorkflows.length}`);
        }
        const conflictPolicy: BundleConflictPolicy =
          values.conflict === 'skip' || values.conflict === 'rename' ? values.conflict : 'overwrite';
        const res = importWorkspaceBundle(userDataDir, filePath, { conflictPolicy });
        return emit(res, `已导入：预设 ${res.importedPresets}、Recipe ${res.importedRecipes}、工作流 ${res.importedWorkflows}（跳过冲突 ${res.skippedConflicts}）`);
      }
      return fail('用法：fcd bundle export <outPath> | import <bundlePath>');
    }

    const target = parseTargetFormat(values.target);
    if (command !== 'convert' && command !== 'batch') return fail('未知命令，可用：convert / batch / presets list / formats / stats / diff / project / pdf / mail-merge / search / preflight / bundle');
    if (!target) return fail(`请通过 -t 指定目标格式：${dynamicTargetFormats().join('/')}`);

    const presets = listPresets(userDataDir);
    const preset = values.preset ? presets.find(p => p.id === values.preset) : undefined;
    if (values.preset && !preset) return fail(`找不到预设：${values.preset}`);

    const baseOptions: ConversionOptions = {
      ...optionsFromPreset(preset, target),
      targetFormat: target,
      pageRanges: values['page-ranges'],
      pageOrientation: values.orientation === 'landscape' ? 'landscape' : 'portrait'
    };
    if (values.output) {
      if (command === 'convert' && values.output.toLowerCase().endsWith(`.${target}`)) {
        baseOptions.outputPath = values.output;
      } else {
        baseOptions.outputDir = values.output;
      }
    }

    const results: { input: string; success: boolean; outputPath?: string; error?: string }[] = [];
    let inputs: string[] = [];

    if (command === 'convert') {
      const input = positionals[0];
      if (!input) return fail('请提供输入文件路径');
      if (!SUPPORTED_EXTENSIONS.includes(path.extname(input).toLowerCase())) {
        return fail(`不支持的输入格式：${path.extname(input)}`);
      }
      inputs = [input];
    } else {
      const dir = positionals[0];
      if (!dir) return fail('请提供文件夹路径');
      const scanned = scanFolder(dir, 500);
      inputs = scanned.files.filter(file => SUPPORTED_EXTENSIONS.includes(path.extname(file).toLowerCase()));
      log(`扫描到 ${inputs.length} 个可转换文件${scanned.truncated ? '（已截断至 500 个）' : ''}`);
    }

    const concurrency = Math.max(1, Math.min(4, Number(values.concurrency) || 2));
    let next = 0;
    const worker = async () => {
      while (next < inputs.length) {
        const input = inputs[next++];
        log(`转换中：${input}`);
        try {
          const result = await converter.convert(input, {
            ...baseOptions,
            targetFormat: baseOptions.targetFormat || detectFormat(input)
          }, progress => log(`  ${progress.progress}% ${progress.message || ''}`));
          results.push({ input, success: result.success, outputPath: result.outputPath, error: result.error });
          log(result.success ? `完成：${result.outputPath}` : `失败：${result.error}`);
        } catch (error) {
          results.push({ input, success: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, inputs.length) }, worker));

    const failed = results.filter(r => !r.success).length;
    const summary = {
      total: results.length,
      succeeded: results.length - failed,
      failed
    };
    return {
      exitCode: failed === 0 ? 0 : failed === results.length ? 1 : 2,
      stdout: json
        ? JSON.stringify({ command, summary, results })
        : results.map(r => `${r.success ? 'OK' : 'FAIL'}\t${r.input}${r.outputPath ? `\t${r.outputPath}` : ''}${r.error ? `\t${r.error}` : ''}`).join('\n')
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 1, stdout: argv.includes('--json') ? JSON.stringify({ error: message }) : `错误：${message}` };
  }
}

/** CLI 入口：stdout 只输出结果，进度与错误走 stderr；mcp 子命令独占 stdio 不追加换行 */
export async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const result = await runCli(argv);
  if (argv[0] !== 'mcp' && result.stdout) process.stdout.write(`${result.stdout}\n`);
  process.exitCode = result.exitCode;
}

if (require.main === module) {
  void main();
}
