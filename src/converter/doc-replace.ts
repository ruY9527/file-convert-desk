/**
 * v5.3 阶段 1：跨格式安全批量替换引擎独立实现（由 doc-search.ts 拆出）。
 * 保持与 doc-search.ts 原有导出签名 100% 兼容，仅输出到独立副本目录，绝不原地覆盖源文件。
 */
import * as fs from 'fs';
import * as path from 'path';
import { diffLines } from 'diff';
import { UserFacingError } from './errors';
import { readTextWithEncoding } from './text-encoding';
import { extractParagraphTexts, replaceInDocxXml, TextReplacement } from './docx-runs';
import { resolvePreservedOutputDir } from './path-safety';
import {
  buildSearchRegex,
  CandidateFile,
  cloneRegex,
  collectMatches,
  extractSearchSegments,
  HTML_EXTS,
  isReplaceSupportedExt,
  MAX_HITS_PER_FILE,
  resolveCandidates,
  searchExtracted
} from './doc-search-extract';
import type { DocSearchOptions } from './doc-search';

export interface DocReplaceOptions extends DocSearchOptions {
  /** 替换文本（按字面量写入，不解析 $1 等反向引用，避免意外展开） */
  replacement: string;
  /** 独立副本输出目录（Dry-Run 时可不传；执行写入时必填） */
  outputDir?: string;
}

export interface DocReplaceDryRunItem {
  filePath: string;
  /** 仅文本类与 DOCX 支持无损写回；其余格式仅提示命中数 */
  supported: boolean;
  matchCount: number;
  /** 精简行级差异预览（无差异或格式不支持时为空串） */
  previewDiff: string;
}

export interface DocReplaceResult {
  outputDir: string;
  /** 已替换并写入副本的文件 */
  replacedFiles: { sourcePath: string; outputPath: string; matchCount: number }[];
  /** 有命中但不支持无损替换，已原样复制到副本目录 */
  unsupportedFiles: { sourcePath: string; outputPath: string; matchCount: number }[];
  /** 跳过/失败的文件 */
  skippedFiles: { filePath: string; reason: string }[];
  /** 复制到副本目录的文件总数（含未命中文件） */
  copiedFiles: number;
  totalReplacements: number;
  cancelled: boolean;
}

const MAX_PREVIEW_DIFF_LINES = 80;
const MAX_PREVIEW_DIFF_CHARS = 4000;
const DOCX_TEXT_PART_RE = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

/** HTML 替换文本实体转义（防止注入标记） */
export function escapeHtmlReplacementText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** XML 替换文本实体转义 */
export function escapeXmlReplacementText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function replacementValueForExt(ext: string, replacement: string): string {
  if (HTML_EXTS.has(ext)) return escapeHtmlReplacementText(replacement);
  if (ext === '.xml') return escapeXmlReplacementText(replacement);
  return replacement;
}

function replacePlainContent(
  content: string,
  regex: RegExp,
  replacement: string
): { content: string; count: number } {
  const re = cloneRegex(regex);
  let count = 0;
  const next = content.replace(re, () => {
    count += 1;
    return replacement;
  });
  return { content: next, count };
}

function collectParagraphReplacements(text: string, regex: RegExp, replacement: string): TextReplacement[] {
  return collectMatches(text, regex).matches.map(match => ({
    start: match.start,
    end: match.end,
    value: replacement
  }));
}

async function replaceDocxContent(
  buffer: Buffer,
  regex: RegExp,
  replacement: string
): Promise<{ buffer: Buffer; count: number; before: string; after: string }> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const partNames = Object.keys(zip.files).filter(name => DOCX_TEXT_PART_RE.test(name)).sort();
  if (partNames.length === 0) throw new UserFacingError('DOCX 缺少可编辑的正文内容');
  const beforeParagraphs: string[] = [];
  const afterParagraphs: string[] = [];
  let count = 0;

  for (const name of partNames) {
    const file = zip.file(name);
    if (!file) continue;
    const xml = await file.async('string');
    beforeParagraphs.push(...extractParagraphTexts(xml));
    const result = replaceInDocxXml(xml, paragraphText =>
      collectParagraphReplacements(paragraphText, regex, replacement)
    );
    if (result.applied > 0) {
      zip.file(name, result.xml);
      count += result.applied;
    }
    afterParagraphs.push(...extractParagraphTexts(result.xml));
  }
  if (count === 0) {
    return { buffer, count: 0, before: beforeParagraphs.join('\n'), after: beforeParagraphs.join('\n') };
  }
  const nextBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return { buffer: nextBuffer, count, before: beforeParagraphs.join('\n'), after: afterParagraphs.join('\n') };
}

export function isSameOrNested(childPath: string, parentPath: string): boolean {
  const rel = path.relative(path.resolve(parentPath), path.resolve(childPath));
  if (rel === '') return true;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function buildPreviewDiff(before: string, after: string): string {
  if (before === after) return '';
  const parts = diffLines(before, after);
  const out: string[] = [];
  let chars = 0;
  let truncated = false;
  for (const part of parts) {
    const prefix = part.added ? '+ ' : part.removed ? '- ' : '  ';
    const lines = part.value.replace(/\n$/, '').split('\n');
    for (const line of lines) {
      if (out.length >= MAX_PREVIEW_DIFF_LINES || chars + line.length > MAX_PREVIEW_DIFF_CHARS) {
        truncated = true;
        break;
      }
      const text = prefix + line;
      out.push(text);
      chars += text.length + 1;
    }
    if (truncated) break;
  }
  return out.join('\n') + (truncated ? '\n…（差异过长，已截断）' : '');
}

async function computeReplacementForFile(
  filePath: string,
  ext: string,
  regex: RegExp,
  replacement: string
): Promise<{ count: number; before: string; after: string; bytes?: Buffer }> {
  if (ext === '.docx') {
    const result = await replaceDocxContent(fs.readFileSync(filePath), regex, replacement);
    return {
      count: result.count,
      before: result.before,
      after: result.after,
      bytes: result.count > 0 ? result.buffer : undefined
    };
  }
  const raw = readTextWithEncoding(filePath);
  const literal = replacementValueForExt(ext, replacement);
  const replaced = replacePlainContent(raw, regex, literal);
  return { count: replaced.count, before: raw, after: replaced.content, bytes: Buffer.from(replaced.content, 'utf-8') };
}

/** Dry-Run：仅计算命中文件、支持写回与否、命中数与行级 Diff 预览，不写任何文件。 */
export async function dryRunDocReplace(options: DocReplaceOptions): Promise<DocReplaceDryRunItem[]> {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少批量替换参数');
  if (typeof options.replacement !== 'string') throw new UserFacingError('缺少替换文本');
  const regex = buildSearchRegex(options);
  const isCancelled = typeof options.isCancelled === 'function' ? options.isCancelled : undefined;
  const skipped: { filePath: string; reason: string }[] = [];
  const { candidates } = resolveCandidates(options.inputPaths, options.extensions, skipped);
  const items: DocReplaceDryRunItem[] = [];

  for (const candidate of candidates) {
    if (isCancelled && isCancelled()) break;
    try {
      if (isReplaceSupportedExt(candidate.ext)) {
        const result = await computeReplacementForFile(
          candidate.filePath, candidate.ext, regex, options.replacement
        );
        if (result.count > 0) {
          items.push({
            filePath: candidate.filePath,
            supported: true,
            matchCount: result.count,
            previewDiff: buildPreviewDiff(result.before, result.after)
          });
        }
        continue;
      }
      const maxHits = Number.isFinite(options.maxHitsPerFile) && Number(options.maxHitsPerFile) > 0
        ? Math.floor(Number(options.maxHitsPerFile))
        : MAX_HITS_PER_FILE;
      const content = await extractSearchSegments(candidate.filePath, candidate.ext);
      const search = searchExtracted(candidate.ext, content, regex, maxHits, isCancelled);
      if (search.hits.length > 0) {
        items.push({
          filePath: candidate.filePath,
          supported: false,
          matchCount: search.hits.length,
          previewDiff: ''
        });
      }
    } catch (error) {
      skipped.push({
        filePath: candidate.filePath,
        reason: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return items;
}

function resolveCopyTarget(
  outputDir: string,
  candidate: CandidateFile,
  prefixRootName: boolean
): string {
  const relDir = path.dirname(candidate.relPath);
  const baseDir = prefixRootName
    ? resolvePreservedOutputDir(outputDir, path.join(path.basename(candidate.rootDir) || 'root', relDir === '.' ? '' : relDir))
    : resolvePreservedOutputDir(outputDir, relDir === '.' ? '' : relDir);
  const fileName = path.basename(candidate.relPath);
  const target = path.resolve(baseDir, fileName);
  const rel = path.relative(path.resolve(outputDir), target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new UserFacingError('输出文件路径越出副本目录，已拒绝写入');
  }
  return target;
}

/** 安全批量替换：强制输出至独立副本目录（保留相对目录结构），源文件永不修改。 */
export async function replaceDocumentsInCopy(options: DocReplaceOptions): Promise<DocReplaceResult> {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少批量替换参数');
  if (typeof options.replacement !== 'string') throw new UserFacingError('缺少替换文本');
  const outputDirRaw = typeof options.outputDir === 'string' ? options.outputDir.trim() : '';
  if (!outputDirRaw) throw new UserFacingError('请选择独立的副本输出目录');
  const outputDir = path.resolve(outputDirRaw);
  const regex = buildSearchRegex(options);
  const isCancelled = typeof options.isCancelled === 'function' ? options.isCancelled : undefined;

  const skipped: { filePath: string; reason: string }[] = [];
  if (Array.isArray(options.inputPaths) && options.inputPaths.length > 0) {
    for (const rawInput of options.inputPaths) {
      if (typeof rawInput !== 'string' || !rawInput.trim()) continue;
      const resolvedInput = path.resolve(rawInput);
      let sourceDir: string;
      let stats: fs.Stats;
      try {
        stats = fs.statSync(resolvedInput);
        sourceDir = stats.isDirectory() ? resolvedInput : path.dirname(resolvedInput);
      } catch {
        continue;
      }
      if (stats.isDirectory()) {
        if (isSameOrNested(outputDir, sourceDir)) {
          throw new UserFacingError('副本输出目录不能与源目录相同，也不能位于源目录内部，请选择独立目录');
        }
        if (isSameOrNested(sourceDir, outputDir)) {
          throw new UserFacingError('源目录位于副本输出目录内部，请选择独立的副本目录');
        }
      } else if (
        path.resolve(outputDir).toLowerCase() === path.resolve(sourceDir).toLowerCase()
        || path.resolve(outputDir) === resolvedInput
      ) {
        throw new UserFacingError('副本输出目录不能与源文件所在目录相同，请选择独立的副本目录');
      }
    }
  }

  const { candidates } = resolveCandidates(options.inputPaths, options.extensions, skipped);
  const rootDirs = new Set(candidates.map(candidate => candidate.rootDir));
  const prefixRootName = rootDirs.size > 1;

  const result: DocReplaceResult = {
    outputDir,
    replacedFiles: [],
    unsupportedFiles: [],
    skippedFiles: skipped,
    copiedFiles: 0,
    totalReplacements: 0,
    cancelled: false
  };

  fs.mkdirSync(outputDir, { recursive: true });
  const usedTargets = new Set<string>();

  const allocateTarget = (candidate: CandidateFile): string => {
    const desired = resolveCopyTarget(outputDir, candidate, prefixRootName);
    const dir = path.dirname(desired);
    const ext = path.extname(desired);
    const base = path.basename(desired, ext);
    let target = desired;
    let n = 0;
    while (usedTargets.has(target.toLowerCase()) || fs.existsSync(target)) {
      n += 1;
      target = path.join(dir, `${base} (${n})${ext}`);
    }
    usedTargets.add(target.toLowerCase());
    return target;
  };

  for (const candidate of candidates) {
    if (isCancelled && isCancelled()) {
      result.cancelled = true;
      break;
    }
    try {
      const targetPath = allocateTarget(candidate);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      if (isReplaceSupportedExt(candidate.ext)) {
        const computed = await computeReplacementForFile(
          candidate.filePath, candidate.ext, regex, options.replacement
        );
        if (computed.count > 0 && computed.bytes) {
          fs.writeFileSync(targetPath, computed.bytes);
          result.replacedFiles.push({
            sourcePath: candidate.filePath,
            outputPath: targetPath,
            matchCount: computed.count
          });
          result.totalReplacements += computed.count;
          result.copiedFiles += 1;
          continue;
        }
        fs.copyFileSync(candidate.filePath, targetPath);
        result.copiedFiles += 1;
        continue;
      }
      fs.copyFileSync(candidate.filePath, targetPath);
      result.copiedFiles += 1;
      const maxHits = Number.isFinite(options.maxHitsPerFile) && Number(options.maxHitsPerFile) > 0
        ? Math.floor(Number(options.maxHitsPerFile))
        : MAX_HITS_PER_FILE;
      const content = await extractSearchSegments(candidate.filePath, candidate.ext);
      const search = searchExtracted(candidate.ext, content, regex, maxHits, isCancelled);
      if (search.hits.length > 0) {
        result.unsupportedFiles.push({
          sourcePath: candidate.filePath,
          outputPath: targetPath,
          matchCount: search.hits.length
        });
      }
    } catch (error) {
      result.skippedFiles.push({
        filePath: candidate.filePath,
        reason: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return result;
}
