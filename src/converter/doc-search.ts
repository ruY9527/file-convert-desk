/**
 * v3.5 阶段 3：跨格式离线全文检索与安全批量替换。
 * 安全与能力边界：
 * - 扫描混合格式（PDF / DOCX / XLSX / PPTX / EPUB / MD / HTML / TXT / CSV / JSON / YAML 等）；
 * - 正则查询限制最大长度并拦截嵌套量词（如 (a+)+），避免 ReDoS 导致主进程假死；支持中途取消；
 * - 导出 CSV（带 UTF-8 BOM）/ Markdown；
 * - 批量替换必须先 Dry-Run 预览命中的文件、命中数与行级 Diff；
 * - 写入时强制输出到独立副本目录（保留相对目录结构），且副本目录不得与源目录相同或嵌套，
 *   绝不原地覆盖源文件。
 */
import * as fs from 'fs';
import * as path from 'path';
import { diffLines } from 'diff';
import { UserFacingError } from './errors';
import { readTextWithEncoding } from './text-encoding';
import { htmlToPlainText } from './doc-text';
import { loadPdfJs } from './dynamic-import';
import { decodeXmlText, extractParagraphTexts, replaceInDocxXml, TextReplacement } from './docx-runs';
import { scanFolder, MAX_SCAN_FILES } from '../main/folder-scanner';
import { resolvePreservedOutputDir } from './path-safety';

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

export interface DocSearchHit {
  /** 如 "第 3 页" / "Sheet1:L12" / "L45" / "段落 2" / "第 1 页幻灯片" */
  location: string;
  /** 命中前后文摘要（换行替换为空格，两端可能带省略号） */
  snippet: string;
  /** 命中在 snippet 中的起始偏移（0-based） */
  matchStart: number;
  /** 命中长度 */
  matchLength: number;
}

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

export const MAX_REGEX_LENGTH = 256;
export const MAX_HITS_PER_FILE = 50;
export const MAX_SEARCH_FILES = MAX_SCAN_FILES;
/** 单文件参与检索/替换的最大字符数（防止超大文本拖死界面） */
export const MAX_SEARCH_FILE_CHARS = 2 * 1024 * 1024;

const SNIPPET_RADIUS = 32;
const MAX_PREVIEW_DIFF_LINES = 80;
const MAX_PREVIEW_DIFF_CHARS = 4000;

/** 纯文本类格式（逐行定位 Lx，支持无损替换） */
const PLAIN_TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.srt', '.vtt', '.log'
]);
const HTML_EXTS = new Set(['.html', '.htm']);
const RICH_SEARCH_EXTS = new Set(['.pdf', '.docx', '.xlsx', '.xlsm', '.pptx', '.epub']);
const REPLACE_TEXT_EXTS = new Set([...PLAIN_TEXT_EXTS, ...HTML_EXTS, '.docx']);

function normalizeExt(ext: string): string {
  const value = ext.trim().toLowerCase();
  if (!value) return '';
  return value.startsWith('.') ? value : `.${value}`;
}

function extName(filePath: string): string {
  return path.extname(filePath).toLowerCase();
}

function isSearchableExt(ext: string): boolean {
  return PLAIN_TEXT_EXTS.has(ext) || HTML_EXTS.has(ext) || RICH_SEARCH_EXTS.has(ext);
}

function isReplaceSupportedExt(ext: string): boolean {
  return REPLACE_TEXT_EXTS.has(ext);
}

/** 扫描结果中的候选文件（保留相对目录结构所需信息） */
interface CandidateFile {
  filePath: string;
  rootDir: string;
  relPath: string;
  ext: string;
}

function resolveCandidates(
  inputPaths: string[],
  extensions: string[] | undefined,
  skipped: { filePath: string; reason: string }[]
): { candidates: CandidateFile[]; scanTruncated: boolean } {
  if (!Array.isArray(inputPaths) || inputPaths.length === 0) {
    throw new UserFacingError('请选择要检索的文件或目录');
  }
  const allowedExts = Array.isArray(extensions) && extensions.length > 0
    ? new Set(extensions.map(normalizeExt).filter(Boolean))
    : null;
  const seen = new Set<string>();
  const candidates: CandidateFile[] = [];
  let scanTruncated = false;

  const pushFile = (filePath: string, rootDir: string, relPath: string) => {
    const ext = extName(filePath);
    if (!isSearchableExt(ext)) {
      skipped.push({ filePath: path.resolve(filePath), reason: `不支持检索的格式：${ext || '无扩展名'}` });
      return;
    }
    if (allowedExts && !allowedExts.has(ext)) return;
    const resolved = path.resolve(filePath);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ filePath: resolved, rootDir: path.resolve(rootDir), relPath, ext });
  };

  for (const rawPath of inputPaths) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) continue;
    const resolved = path.resolve(rawPath);
    let stats: fs.Stats;
    try {
      stats = fs.statSync(resolved);
    } catch {
      skipped.push({ filePath: resolved, reason: '路径不存在或无法访问' });
      continue;
    }
    if (stats.isFile()) {
      pushFile(resolved, path.dirname(resolved), path.basename(resolved));
      continue;
    }
    if (!stats.isDirectory()) {
      skipped.push({ filePath: resolved, reason: '不支持的路径类型' });
      continue;
    }
    const scan = scanFolder(resolved, MAX_SCAN_FILES);
    if (scan.truncated) scanTruncated = true;
    for (let i = 0; i < scan.files.length; i += 1) {
      const filePath = path.resolve(scan.files[i]);
      const rel = path.relative(resolved, filePath);
      pushFile(filePath, resolved, rel);
    }
  }
  return { candidates, scanTruncated };
}

/** 检查正则中是否存在明显的嵌套量词（如 (a+)+ / (?:a*)* / (\w+){2,}） */
function detectNestedQuantifier(pattern: string): boolean {
  interface Frame { hasQuantifier: boolean; isGroup: boolean }
  const stack: Frame[] = [{ hasQuantifier: false, isGroup: false }];
  let inCharClass = false;
  let escaped = false;

  const current = () => stack[stack.length - 1];

  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (inCharClass) {
      if (ch === ']') inCharClass = false;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === '(') {
      stack.push({ hasQuantifier: false, isGroup: true });
      // 跳过 (?...) 分组前缀，避免把 '?' 当量词
      if (pattern[i + 1] === '?') {
        i += 1;
        if (pattern[i + 1] === '<' && pattern[i + 2] !== '=' && pattern[i + 2] !== '!') {
          // 命名分组 (?<name>...)
          const end = pattern.indexOf('>', i + 2);
          if (end > 0) i = end;
        }
      }
      continue;
    }
    if (ch === ')') {
      if (stack.length > 1) {
        const frame = stack.pop()!;
        const next = pattern[i + 1];
        const isQuantified = next === '*' || next === '+' || next === '?' || next === '{';
        if (isQuantified && frame.hasQuantifier) return true;
        // 外层分组内出现了被量词修饰的整体，标记为含量词
        if (isQuantified) current().hasQuantifier = true;
      }
      continue;
    }
    if (ch === '*' || ch === '+' || ch === '?') {
      current().hasQuantifier = true;
      continue;
    }
    if (ch === '{') {
      const rest = pattern.slice(i);
      const m = /^\{(\d+)(?:,(\d*))?\}/.exec(rest);
      if (m) {
        current().hasQuantifier = true;
        i += m[0].length - 1;
      }
    }
  }
  return false;
}

/** 校验正则安全性：返回 { safe, reason }，不抛异常，便于 UI 预检 */
export function validateRegexSafety(pattern: string): { safe: boolean; reason?: string } {
  if (typeof pattern !== 'string' || pattern.length === 0) {
    return { safe: false, reason: '检索关键词不能为空' };
  }
  if (pattern.length > MAX_REGEX_LENGTH) {
    return { safe: false, reason: `正则表达式过长（最多 ${MAX_REGEX_LENGTH} 字符）` };
  }
  if (detectNestedQuantifier(pattern)) {
    return { safe: false, reason: '正则表达式包含不安全的嵌套量词（如 (a+)+），已拒绝执行' };
  }
  return { safe: true };
}

/** 同上，校验不通过抛出 UserFacingError */
export function assertSafeRegex(pattern: string): void {
  if (typeof pattern !== 'string' || pattern.length === 0) {
    throw new UserFacingError('检索关键词不能为空');
  }
  if (pattern.length > MAX_REGEX_LENGTH) {
    throw new UserFacingError(`正则表达式过长（最多 ${MAX_REGEX_LENGTH} 字符）`);
  }
  if (detectNestedQuantifier(pattern)) {
    throw new UserFacingError('正则表达式包含不安全的嵌套量词，可能引发 ReDoS，请简化后重试');
  }
}

function escapeRegExpLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 根据检索选项构建全局匹配正则（自带 ReDoS 守卫） */
export function buildSearchRegex(
  options: Pick<DocSearchOptions, 'query' | 'isRegex' | 'ignoreCase' | 'wholeWord'>
): RegExp {
  if (!options || typeof options.query !== 'string' || options.query.length === 0) {
    throw new UserFacingError('检索关键词不能为空');
  }
  const query = options.query;
  if (!query.trim()) throw new UserFacingError('检索关键词不能为空');
  if (options.isRegex) assertSafeRegex(query);
  else if (query.length > 2000) throw new UserFacingError('检索关键词过长（最多 2000 字符）');

  let source = options.isRegex ? query : escapeRegExpLiteral(query);
  if (options.wholeWord) {
    const boundary = '[A-Za-z0-9_]';
    source = `(?<!${boundary})(?:${source})(?!${boundary})`;
  }
  const flags = `g${options.ignoreCase ? 'i' : ''}`;
  try {
    return new RegExp(source, flags);
  } catch (error) {
    if (options.isRegex) {
      throw new UserFacingError(`正则表达式语法错误：${error instanceof Error ? error.message : String(error)}`);
    }
    throw error;
  }
}

function cloneRegex(regex: RegExp): RegExp {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  return new RegExp(regex.source, flags);
}

/** 在纯文本中收集所有命中（含零宽匹配保护） */
function collectMatches(text: string, regex: RegExp, maxMatches: number = Number.MAX_SAFE_INTEGER): {
  matches: { start: number; end: number; text: string }[];
  truncated: boolean;
} {
  const re = cloneRegex(regex);
  const matches: { start: number; end: number; text: string }[] = [];
  let truncated = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (matches.length >= maxMatches) {
      truncated = true;
      break;
    }
    const start = m.index;
    const value = m[0];
    matches.push({ start, end: start + value.length, text: value });
    if (value.length === 0) {
      if (re.lastIndex >= text.length) break;
      re.lastIndex += 1;
    }
  }
  return { matches, truncated };
}

function makeSnippet(text: string, start: number, length: number): { snippet: string; matchStart: number; matchLength: number } {
  const from = Math.max(0, start - SNIPPET_RADIUS);
  const to = Math.min(text.length, start + length + SNIPPET_RADIUS);
  const prefix = from > 0 ? '…' : '';
  const suffix = to < text.length ? '…' : '';
  const raw = text.slice(from, to).replace(/\r?\n/g, ' ');
  return {
    snippet: `${prefix}${raw}${suffix}`,
    matchStart: prefix.length + (start - from),
    matchLength: Math.min(length, text.length - start)
  };
}

function buildLineOffsets(text: string): number[] {
  const offsets: number[] = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') offsets.push(i + 1);
  }
  return offsets;
}

function lineAt(offsets: number[], index: number): number {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** 在单个文本段中检索并生成命中列表 */
function searchSegment(
  segmentText: string,
  location: string,
  regex: RegExp,
  maxHits: number,
  shouldCancel?: () => boolean
): { hits: DocSearchHit[]; truncated: boolean; cancelled: boolean } {
  const re = cloneRegex(regex);
  const hits: DocSearchHit[] = [];
  let truncated = false;
  let cancelled = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(segmentText)) !== null) {
    if (shouldCancel && shouldCancel()) {
      cancelled = true;
      break;
    }
    if (hits.length >= maxHits) {
      truncated = true;
      break;
    }
    const value = m[0];
    const snip = makeSnippet(segmentText, m.index, value.length);
    hits.push({ location, ...snip });
    if (value.length === 0) {
      if (re.lastIndex >= segmentText.length) break;
      re.lastIndex += 1;
    }
  }
  return { hits, truncated, cancelled };
}

interface ExtractedSegment {
  location: string;
  text: string;
}

interface ExtractedContent {
  segments: ExtractedSegment[];
  /** 用于 Diff 预览的完整文本（仅文本类/DOCX 填充） */
  fullText?: string;
  /** 原始纯文本读取结果（HTML 为纯文本，文本类为原文） */
  truncated?: boolean;
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

function capText(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_SEARCH_FILE_CHARS) return { text, truncated: false };
  return { text: text.slice(0, MAX_SEARCH_FILE_CHARS), truncated: true };
}

function textSegmentsFromContent(text: string): ExtractedSegment[] {
  // 整段保留，位置信息由调用方按行号动态映射（见 searchTextContent）
  return [{ location: '', text }];
}

async function extractPdfSegments(filePath: string): Promise<ExtractedSegment[]> {
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdfjsLib = await loadPdfJs();
  const pdf: any = await pdfjsLib.getDocument({ data }).promise;
  try {
    const segments: ExtractedSegment[] = [];
    for (let i = 1; i <= pdf.numPages; i += 1) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let lastY: number | undefined;
      let current = '';
      for (const item of content.items as any[]) {
        if (typeof item.str !== 'string') continue;
        const y = Array.isArray(item.transform) ? item.transform[5] : undefined;
        if (lastY !== undefined && y !== undefined && Math.abs(y - lastY) > 2) {
          if (current.trim()) lines.push(current.trim());
          current = '';
        }
        current += item.str;
        if (item.hasEOL) {
          if (current.trim()) lines.push(current.trim());
          current = '';
        }
        lastY = y;
      }
      if (current.trim()) lines.push(current.trim());
      const pageText = capText(lines.join('\n')).text;
      if (pageText) segments.push({ location: `第 ${i} 页`, text: pageText });
    }
    return segments;
  } finally {
    await pdf.destroy();
  }
}

async function extractDocxSegments(filePath: string): Promise<ExtractedContent> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const entry = zip.file('word/document.xml');
  if (!entry) throw new UserFacingError('DOCX 缺少 word/document.xml');
  const xml = await entry.async('string');
  const paragraphs = extractParagraphTexts(xml);
  const segments: ExtractedSegment[] = [];
  paragraphs.forEach((text, idx) => {
    const normalized = normalizeNewlines(text);
    if (normalized) segments.push({ location: `段落 ${idx + 1}`, text: capText(normalized).text });
  });
  return { segments, fullText: paragraphs.join('\n') };
}

async function extractXlsxSegments(filePath: string): Promise<ExtractedSegment[]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(fs.readFileSync(filePath), { type: 'buffer', cellDates: false });
  const segments: ExtractedSegment[] = [];
  let cells = 0;
  const MAX_CELLS = 200000;
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1, raw: false, defval: '', blankrows: false
    });
    for (let r = 0; r < rows.length; r += 1) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      for (let c = 0; c < row.length; c += 1) {
        if (cells >= MAX_CELLS) return segments;
        const cellValue = row[c];
        if (cellValue === null || cellValue === undefined) continue;
        const text = String(cellValue);
        if (!text) continue;
        cells += 1;
        const capped = capText(text).text;
        segments.push({
          location: `${sheetName}:${XLSX.utils.encode_cell({ r, c })}`,
          text: capped
        });
      }
    }
  }
  return segments;
}

async function extractPptxSegments(filePath: string): Promise<ExtractedSegment[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const entries = Object.keys(zip.files)
    .map(name => ({ name, m: /^ppt\/slides\/slide(\d+)\.xml$/.exec(name) }))
    .filter(item => item.m) as { name: string; m: RegExpExecArray }[];
  entries.sort((a, b) => Number(a.m[1]) - Number(b.m[1]));
  const segments: ExtractedSegment[] = [];
  for (const entry of entries) {
    const xml = await zip.file(entry.name)!.async('string');
    const texts: string[] = [];
    const re = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) {
      const text = decodeXmlText(m[1]);
      if (text) texts.push(text);
    }
    const slideText = capText(texts.join(' ')).text;
    if (slideText) {
      segments.push({ location: `第 ${Number(entry.m[1])} 页幻灯片`, text: slideText });
    }
  }
  return segments;
}

async function extractEpubSegments(filePath: string): Promise<ExtractedSegment[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const entries = Object.keys(zip.files)
    .filter(name => /\.(x?html?|htm)$/i.test(name) && !/^META-INF\//i.test(name))
    .sort();
  const segments: ExtractedSegment[] = [];
  for (let idx = 0; idx < entries.length; idx += 1) {
    const entry = zip.file(entries[idx]);
    if (!entry) continue;
    const html = await entry.async('string');
    const text = capText(normalizeNewlines(htmlToPlainText(html))).text;
    if (text) segments.push({ location: `章节 ${idx + 1}`, text });
  }
  return segments;
}

/** 读取文件并提取可检索的文本段（按格式返回位置信息） */
async function extractSearchSegments(filePath: string, ext: string): Promise<ExtractedContent> {
  if (ext === '.pdf') return { segments: await extractPdfSegments(filePath) };
  if (ext === '.docx') return extractDocxSegments(filePath);
  if (ext === '.xlsx' || ext === '.xlsm') return { segments: await extractXlsxSegments(filePath) };
  if (ext === '.pptx') return { segments: await extractPptxSegments(filePath) };
  if (ext === '.epub') return { segments: await extractEpubSegments(filePath) };

  const raw = readTextWithEncoding(filePath);
  if (HTML_EXTS.has(ext)) {
    const plain = capText(normalizeNewlines(htmlToPlainText(raw)));
    return { segments: textSegmentsFromContent(plain.text), fullText: plain.text, truncated: plain.truncated };
  }
  const normalized = capText(normalizeNewlines(raw));
  return { segments: textSegmentsFromContent(normalized.text), fullText: normalized.text, truncated: normalized.truncated };
}

function searchExtracted(
  ext: string,
  content: ExtractedContent,
  regex: RegExp,
  maxHits: number,
  shouldCancel?: () => boolean
): { hits: DocSearchHit[]; truncated: boolean; cancelled: boolean } {
  const hits: DocSearchHit[] = [];
  let truncated = Boolean(content.truncated);
  let cancelled = false;

  // 纯文本类：整段匹配后按行号定位 Lx
  if (content.fullText !== undefined && content.segments.length === 1 && content.segments[0].location === '') {
    const text = content.fullText;
    const offsets = buildLineOffsets(text);
    const re = cloneRegex(regex);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (shouldCancel && shouldCancel()) {
        cancelled = true;
        break;
      }
      if (hits.length >= maxHits) {
        truncated = true;
        break;
      }
      const value = m[0];
      const snip = makeSnippet(text, m.index, value.length);
      hits.push({ location: `L${lineAt(offsets, m.index)}`, ...snip });
      if (value.length === 0) {
        if (re.lastIndex >= text.length) break;
        re.lastIndex += 1;
      }
    }
    return { hits, truncated, cancelled };
  }

  for (const segment of content.segments) {
    if (hits.length >= maxHits) {
      truncated = true;
      break;
    }
    if (shouldCancel && shouldCancel()) {
      cancelled = true;
      break;
    }
    const remaining = maxHits - hits.length;
    const result = searchSegment(segment.text, segment.location, regex, remaining, shouldCancel);
    hits.push(...result.hits);
    if (result.truncated) truncated = true;
    if (result.cancelled) {
      cancelled = true;
      break;
    }
  }
  return { hits, truncated, cancelled };
}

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

/** 把检索报告写入文件（不覆盖已有文件，自动递增文件名） */
export function writeSearchExport(content: string, outputPath: string): string {
  const target = nextAvailablePath(path.dirname(outputPath), path.basename(outputPath, path.extname(outputPath)), path.extname(outputPath));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf-8');
  return target;
}

function nextAvailablePath(dir: string, base: string, ext: string): string {
  for (let n = 0; n < 10000; n += 1) {
    const name = n === 0 ? `${base}${ext}` : `${base} (${n})${ext}`;
    const candidate = path.join(dir, name);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new UserFacingError('可用文件名已耗尽，请更换保存位置');
}

function escapeHtmlReplacement(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXmlReplacement(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function replacementValueForExt(ext: string, replacement: string): string {
  if (HTML_EXTS.has(ext)) return escapeHtmlReplacement(replacement);
  if (ext === '.xml') return escapeXmlReplacement(replacement);
  return replacement;
}

/** 对纯文本内容执行正则替换（按字面量返回替换文本，不解析 $n） */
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

const DOCX_TEXT_PART_RE = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

/** 对 DOCX 执行跨 run 替换，返回新 Buffer、命中总数及替换前后全文 */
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

function isSameOrNested(childPath: string, parentPath: string): boolean {
  const rel = path.relative(path.resolve(parentPath), path.resolve(childPath));
  if (rel === '') return true;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** 精简行级差异预览：最多 80 行 / 4000 字符 */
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

/** 读取支持写回格式的替换结果（文本类或 DOCX） */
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

/**
 * Dry-Run：仅计算命中文件、支持写回与否、命中数与行级 Diff 预览，不写任何文件。
 */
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
      // 不支持写回的格式：统计命中数（用检索上限保护）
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
  let baseDir: string;
  if (prefixRootName) {
    const rootName = path.basename(candidate.rootDir) || 'root';
    const base = resolvePreservedOutputDir(outputDir, path.join(rootName, relDir === '.' ? '' : relDir));
    baseDir = base;
  } else {
    baseDir = resolvePreservedOutputDir(outputDir, relDir === '.' ? '' : relDir);
  }
  const fileName = path.basename(candidate.relPath);
  const target = path.resolve(baseDir, fileName);
  const rel = path.relative(path.resolve(outputDir), target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new UserFacingError('输出文件路径越出副本目录，已拒绝写入');
  }
  return target;
}

/**
 * 安全批量替换：强制输出至独立副本目录（保留相对目录结构），
 * 源文件永不修改；副本目录不得与源目录相同或嵌套；支持同名防覆盖与中途取消。
 */
export async function replaceDocumentsInCopy(options: DocReplaceOptions): Promise<DocReplaceResult> {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少批量替换参数');
  if (typeof options.replacement !== 'string') throw new UserFacingError('缺少替换文本');
  const outputDirRaw = typeof options.outputDir === 'string' ? options.outputDir.trim() : '';
  if (!outputDirRaw) throw new UserFacingError('请选择独立的副本输出目录');
  const outputDir = path.resolve(outputDirRaw);
  const regex = buildSearchRegex(options);
  const isCancelled = typeof options.isCancelled === 'function' ? options.isCancelled : undefined;

  const skipped: { filePath: string; reason: string }[] = [];
  // 先校验副本目录：不得与任何源目录相同或嵌套（双向拦截）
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
      } else {
        // 单文件输入：至少禁止把副本写回源文件所在目录（避免与源文件混淆），允许其子目录作为独立副本目录
        if (path.resolve(outputDir).toLowerCase() === path.resolve(sourceDir).toLowerCase()
          || path.resolve(outputDir) === resolvedInput) {
          throw new UserFacingError('副本输出目录不能与源文件所在目录相同，请选择独立的副本目录');
        }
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
        // 无命中：原样复制
        fs.copyFileSync(candidate.filePath, targetPath);
        result.copiedFiles += 1;
        continue;
      }
      // 非无损写回格式：原样复制，并在命中时记录 unsupported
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

export { isSearchableExt, isReplaceSupportedExt, isSameOrNested };
