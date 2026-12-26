/**
 * v5.3 阶段 1：文档工作台与数据工具 CLI 子命令处理器。
 */
import { analyzeDocuments } from '../../converter/doc-stats';
import { diffDocuments } from '../../converter/doc-diff';
import { cleanTable, mergeTables, splitTable, TableExportFormat } from '../../converter/table-workbench';
import { buildBook, sortChaptersNaturally } from '../../converter/book-builder';
import { inspectOfficeMetadata, stripOfficeMetadata } from '../../converter/office-metadata';
import { buildDeliveryPackage } from '../../converter/delivery-packager';
import { maskTableColumns, profileTable, ColumnMaskStrategy } from '../../converter/table-privacy';
import { diffStructuredFiles, formatDataDiffMarkdown } from '../../converter/data-diff';
import { buildStaticSiteZip } from '../../converter/static-site-builder';
import { formatDirTreeMarkdown, generateDirTreeReport } from '../../converter/dir-tree-report';
import { buildMarkdownSlidesFile } from '../../converter/md-slides';
import { formatTableSummaryMarkdown, summarizeTable } from '../../converter/table-summary';
import { inferSchema, loadStructuredData, validateAgainstSchema } from '../../converter/schema-validator';
import { lintDirectoryFilenames } from '../../converter/filename-lint';
import { runMailMerge, MailMergeTargetFormat, MAIL_MERGE_TARGET_FORMATS } from '../../converter/mail-merge';
import { searchDocuments } from '../../converter/doc-search';
import { CliContext, CliRunResult } from '../types';

export async function handleWorkbenchCommand(command: string, ctx: CliContext): Promise<CliRunResult | null> {
  const { values, positionals, json, fail, emit } = ctx;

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

  if (command === 'slides') {
    const input = positionals[0];
    if (!input || !values.output) return fail('用法：fcd slides <input.md> -o <out.html> [--title NAME] [--json]');
    const res = buildMarkdownSlidesFile(input, values.output, values.title);
    return emit(res, `已生成离线幻灯片：${res.outputPath}（${res.slideCount} 页）`);
  }

  if (command === 'table-summary') {
    const filePath = positionals[0];
    if (!filePath || !values.column) return fail('用法：fcd table-summary <file> --column GROUP [--query VALUE_COL] [--json]');
    const res = summarizeTable(filePath, values.column, values.query);
    return emit(res, formatTableSummaryMarkdown(res));
  }

  if (command === 'schema-infer') {
    const filePath = positionals[0];
    if (!filePath) return fail('用法：fcd schema-infer <sample.json|yaml> [--json]');
    const schema = inferSchema(loadStructuredData(filePath));
    return emit(schema, JSON.stringify(schema, null, 2));
  }

  if (command === 'schema-validate') {
    const [samplePath, targetPath] = positionals;
    if (!samplePath || !targetPath) return fail('用法：fcd schema-validate <sample> <target> [--json]');
    const schema = inferSchema(loadStructuredData(samplePath));
    const res = validateAgainstSchema(loadStructuredData(targetPath), schema);
    return {
      exitCode: res.valid ? 0 : 2,
      stdout: json ? JSON.stringify(res) : (res.valid ? '校验通过' : res.issues.map(i => `${i.path}: ${i.message}`).join('\n'))
    };
  }

  if (command === 'filename-lint') {
    const dir = positionals[0];
    if (!dir) return fail('用法：fcd filename-lint <dir> [--json]');
    const res = lintDirectoryFilenames(dir);
    return {
      exitCode: res.issueCount === 0 ? 0 : 2,
      stdout: json ? JSON.stringify(res) : (res.issueCount === 0 ? '命名规范体检通过' : res.issues.map(i => `[${i.code}] ${i.fileName}: ${i.message}`).join('\n'))
    };
  }

  if (command === 'data-diff') {
    const [leftPath, rightPath] = positionals;
    if (!leftPath || !rightPath) return fail('用法：fcd data-diff <left> <right> [--json]');
    const res = diffStructuredFiles(leftPath, rightPath);
    return emit(res, formatDataDiffMarkdown(res));
  }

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

  if (command === 'dir-report') {
    const dir = positionals[0];
    if (!dir) return fail('用法：fcd dir-report <dir> [--json]');
    const report = generateDirTreeReport(dir);
    return emit(report, formatDirTreeMarkdown(report));
  }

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

  return null;
}
