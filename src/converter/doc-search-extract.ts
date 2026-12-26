/**
 * v5.3 阶段 1：跨格式全文检索与批量替换的公共底层（文本段提取、候选文件扫描与 ReDoS 正则守卫）。
 * 独立于检索引擎与替换引擎，消除模块间循环依赖。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { readTextWithEncoding } from './text-encoding';
import { htmlToPlainText } from './doc-text';
import { loadPdfJs } from './dynamic-import';
import { decodeXmlText, extractParagraphTexts } from './docx-runs';
import { scanFolder, MAX_SCAN_FILES } from '../main/folder-scanner';

export const MAX_REGEX_LENGTH = 256;
export const MAX_HITS_PER_FILE = 50;
export const MAX_SEARCH_FILES = MAX_SCAN_FILES;
/** 单文件参与检索/替换的最大字符数（防止超大文本拖死界面） */
export const MAX_SEARCH_FILE_CHARS = 2 * 1024 * 1024;
const SNIPPET_RADIUS = 32;

/** 纯文本类格式（逐行定位 Lx，支持无损替换） */
export const PLAIN_TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.srt', '.vtt', '.log'
]);
export const HTML_EXTS = new Set(['.html', '.htm']);
export const RICH_SEARCH_EXTS = new Set(['.pdf', '.docx', '.xlsx', '.xlsm', '.pptx', '.epub']);
export const REPLACE_TEXT_EXTS = new Set([...PLAIN_TEXT_EXTS, ...HTML_EXTS, '.docx']);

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

export interface DocSearchQueryOptions {
  query: string;
  isRegex?: boolean;
  ignoreCase?: boolean;
  wholeWord?: boolean;
}

export interface CandidateFile {
  filePath: string;
  rootDir: string;
  relPath: string;
  ext: string;
}

export interface ExtractedSegment {
  location: string;
  text: string;
}

export interface ExtractedContent {
  segments: ExtractedSegment[];
  fullText?: string;
  truncated?: boolean;
}

function normalizeExt(ext: string): string {
  const value = ext.trim().toLowerCase();
  if (!value) return '';
  return value.startsWith('.') ? value : `.${value}`;
}

function extName(filePath: string): string {
  return path.extname(filePath).toLowerCase();
}

export function isSearchableExt(ext: string): boolean {
  return PLAIN_TEXT_EXTS.has(ext) || HTML_EXTS.has(ext) || RICH_SEARCH_EXTS.has(ext);
}

export function isReplaceSupportedExt(ext: string): boolean {
  return REPLACE_TEXT_EXTS.has(ext);
}

export function resolveCandidates(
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
      if (pattern[i + 1] === '?') {
        i += 1;
        if (pattern[i + 1] === '<' && pattern[i + 2] !== '=' && pattern[i + 2] !== '!') {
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
export function buildSearchRegex(options: DocSearchQueryOptions): RegExp {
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

export function cloneRegex(regex: RegExp): RegExp {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  return new RegExp(regex.source, flags);
}

export function collectMatches(text: string, regex: RegExp, maxMatches: number = Number.MAX_SAFE_INTEGER): {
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

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

function capText(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_SEARCH_FILE_CHARS) return { text, truncated: false };
  return { text: text.slice(0, MAX_SEARCH_FILE_CHARS), truncated: true };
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
        segments.push({
          location: `${sheetName}:${XLSX.utils.encode_cell({ r, c })}`,
          text: capText(text).text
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
export async function extractSearchSegments(filePath: string, ext: string): Promise<ExtractedContent> {
  if (ext === '.pdf') return { segments: await extractPdfSegments(filePath) };
  if (ext === '.docx') return extractDocxSegments(filePath);
  if (ext === '.xlsx' || ext === '.xlsm') return { segments: await extractXlsxSegments(filePath) };
  if (ext === '.pptx') return { segments: await extractPptxSegments(filePath) };
  if (ext === '.epub') return { segments: await extractEpubSegments(filePath) };

  const raw = readTextWithEncoding(filePath);
  if (HTML_EXTS.has(ext)) {
    const plain = capText(normalizeNewlines(htmlToPlainText(raw)));
    return { segments: [{ location: '', text: plain.text }], fullText: plain.text, truncated: plain.truncated };
  }
  const normalized = capText(normalizeNewlines(raw));
  return { segments: [{ location: '', text: normalized.text }], fullText: normalized.text, truncated: normalized.truncated };
}

export function searchExtracted(
  _ext: string,
  content: ExtractedContent,
  regex: RegExp,
  maxHits: number,
  shouldCancel?: () => boolean
): { hits: DocSearchHit[]; truncated: boolean; cancelled: boolean } {
  const hits: DocSearchHit[] = [];
  let truncated = Boolean(content.truncated);
  let cancelled = false;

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
