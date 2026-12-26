/**
 * v3.5 阶段 3 / v5.3 阶段 1 模块化瘦身：跨格式离线全文检索与报告导出。
 * 底层多格式文本段提取与 ReDoS 正则守卫位于 doc-search-extract.ts，
 * 安全批量替换引擎位于 doc-replace.ts，本文件保持原有全部导出 100% 兼容。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import {
  assertSafeRegex,
  buildSearchRegex,
  DocSearchHit,
  extractSearchSegments,
  isReplaceSupportedExt,
  isSearchableExt,
  MAX_HITS_PER_FILE,
  MAX_REGEX_LENGTH,
  MAX_SEARCH_FILE_CHARS,
  MAX_SEARCH_FILES,
  resolveCandidates,
  searchExtracted,
  validateRegexSafety
} from './doc-search-extract';
import {
  dryRunDocReplace,
  isSameOrNested,
  replaceDocumentsInCopy
} from './doc-replace';
import type {
  DocReplaceDryRunItem,
  DocReplaceOptions,
  DocReplaceResult
} from './doc-replace';

export interface DocSearchOptions {
  /** 文件或目录（目录复用 folder-scanner 递归扫描，上限 500） */
  inputPaths: string[];
  query: string;
  isRegex?: boolean;
  ignoreCase?: boolean;
  wholeWord?: boolean;
  /** 可选扩展名过滤，如 ['pdf', 'docx'] 或 ['.md'] */
  extensions?: string[];
  /** 每个文件最多返回的命中数，默认 50 */
  maxHitsPerFile?: number;
  isCancelled?: () => boolean;
}

export type { DocSearchHit, DocReplaceOptions, DocReplaceDryRunItem, DocReplaceResult };

export interface DocSearchFileResult {
  filePath: string;
  /** 小写扩展名，不含点，如 pdf / docx / md */
  format: string;
  hits: DocSearchHit[];
  /** 命中或内容被截断 */
  truncated: boolean;
  /** 文件级信息（如内容过长已截断） */
  notice?: string;
}

export interface DocSearchResult {
  files: DocSearchFileResult[];
  skipped: { filePath: string; reason: string }[];
  /** 候选文件数 */
  totalFiles: number;
  /** 成功扫描的文件数 */
  searchedFiles: number;
  totalHits: number;
  /** 命中的文件数 */
  hitFiles: number;
  cancelled: boolean;
  /** 扫描阶段触及 500 文件上限或内容截断 */
  truncated: boolean;
}

export {
  MAX_REGEX_LENGTH,
  MAX_HITS_PER_FILE,
  MAX_SEARCH_FILES,
  MAX_SEARCH_FILE_CHARS,
  validateRegexSafety,
  assertSafeRegex,
  buildSearchRegex,
  dryRunDocReplace,
  replaceDocumentsInCopy,
  isSearchableExt,
  isReplaceSupportedExt,
  isSameOrNested
};

/**
 * 跨格式全文检索：扫描 inputPaths（文件或目录，目录上限 500 个文件），
 * 返回每个文件的命中位置/摘要与汇总报告。
 */
export async function searchDocuments(options: DocSearchOptions): Promise<DocSearchResult> {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少检索参数');
  const regex = buildSearchRegex(options);
  const maxHits = Number.isFinite(options.maxHitsPerFile) && Number(options.maxHitsPerFile) > 0
    ? Math.floor(Number(options.maxHitsPerFile))
    : MAX_HITS_PER_FILE;
  const isCancelled = typeof options.isCancelled === 'function' ? options.isCancelled : undefined;

  const skipped: { filePath: string; reason: string }[] = [];
  const { candidates, scanTruncated } = resolveCandidates(options.inputPaths, options.extensions, skipped);
  const files: DocSearchFileResult[] = [];
  let cancelled = false;
  let truncated = scanTruncated;
  let totalHits = 0;

  for (const candidate of candidates) {
    if (isCancelled && isCancelled()) {
      cancelled = true;
      break;
    }
    try {
      const content = await extractSearchSegments(candidate.filePath, candidate.ext);
      const result = searchExtracted(candidate.ext, content, regex, maxHits, isCancelled);
      if (result.cancelled) cancelled = true;
      if (result.truncated) truncated = true;
      totalHits += result.hits.length;
      files.push({
        filePath: candidate.filePath,
        format: candidate.ext.slice(1),
        hits: result.hits,
        truncated: result.truncated,
        notice: content.truncated ? '文件内容过长，仅检索前部分内容' : undefined
      });
      if (cancelled) break;
    } catch (error) {
      skipped.push({
        filePath: candidate.filePath,
        reason: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return {
    files,
    skipped,
    totalFiles: candidates.length,
    searchedFiles: files.length,
    totalHits,
    hitFiles: files.filter(file => file.hits.length > 0).length,
    cancelled,
    truncated
  };
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 导出检索结果为带 UTF-8 BOM 的 CSV */
export function exportSearchCsv(result: DocSearchResult): string {
  const header = ['文件路径', '格式', '位置', '命中摘要'];
  const rows: string[][] = [];
  for (const file of result.files) {
    for (const hit of file.hits) {
      rows.push([file.filePath, file.format, hit.location, hit.snippet]);
    }
  }
  const lines = [header, ...rows].map(row => row.map(csvCell).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** 导出检索结果为 Markdown 报告 */
export function exportSearchMarkdown(result: DocSearchResult, title = '跨格式全文检索报告'): string {
  const lines: string[] = [
    `# ${title}`,
    '',
    `- 候选文件：${result.totalFiles}`,
    `- 已扫描：${result.searchedFiles}`,
    `- 命中文件：${result.hitFiles}`,
    `- 命中总数：${result.totalHits}`,
    ''
  ];
  const hitFiles = result.files.filter(file => file.hits.length > 0);
  if (hitFiles.length === 0) {
    lines.push('未找到匹配结果。', '');
    return lines.join('\n');
  }
  lines.push('| 文件 | 格式 | 位置 | 命中摘要 |', '| --- | --- | --- | --- |');
  for (const file of hitFiles) {
    for (const hit of file.hits) {
      lines.push(`| ${escapeMdCell(file.filePath)} | ${file.format} | ${escapeMdCell(hit.location)} | ${escapeMdCell(hit.snippet)} |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

function nextAvailablePath(dir: string, base: string, ext: string): string {
  for (let n = 0; n < 10000; n += 1) {
    const name = n === 0 ? `${base}${ext}` : `${base} (${n})${ext}`;
    const candidate = path.join(dir, name);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new UserFacingError('可用文件名已耗尽，请更换保存位置');
}

/** 把检索报告写入文件（不覆盖已有文件，自动递增文件名） */
export function writeSearchExport(content: string, outputPath: string): string {
  const target = nextAvailablePath(path.dirname(outputPath), path.basename(outputPath, path.extname(outputPath)), path.extname(outputPath));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf-8');
  return target;
}
