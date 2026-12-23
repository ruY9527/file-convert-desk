import * as fs from 'fs';
import * as path from 'path';
import { extractDocText } from './doc-text';

export type DocSplitMode =
  | { kind: 'heading'; level: 1 | 2 }
  | { kind: 'chars'; maxChars: number }
  | { kind: 'paragraphs'; maxParagraphs: number };

export interface SplitPart {
  /** 从 0 开始的序号 */
  index: number;
  /** 安全文件名（含扩展名，如 00-前言.md、01-引言.md） */
  filename: string;
  /** 标题（用于命名与 TOC） */
  title: string;
  /** 该分片的正文 */
  content: string;
}

export interface MergeOptions {
  /** 插入分隔线或分页符 */
  separator?: 'none' | 'hr' | 'pagebreak';
  /** 以文件名作为一级标题 */
  filenameAsHeading?: boolean;
  /** 自动生成总目录（TOC） */
  generateToc?: boolean;
  /** 合并文档标题 */
  title?: string;
}

export interface MergeInput {
  name: string;
  content: string;
}

/** 清洗标题生成 Windows/macOS 均安全的文件名片段 */
export function sanitizeDocFilename(title: string, fallback = '未命名'): string {
  const cleaned = title
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/:*?"<>|#`]/g, '')
    .replace(/^\s+|\s+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 60);
  return cleaned || fallback;
}

/**
 * 复用全局防覆盖策略：从候选路径开始找第一个不存在的文件名（自动追加 (1)/(2)…）。
 * 传入 fileExists 便于单元测试注入虚拟文件系统。
 */
export function findAvailableOutputPath(
  candidate: string,
  fileExists: (target: string) => boolean = target => fs.existsSync(target)
): string {
  const dir = path.dirname(candidate);
  const ext = path.extname(candidate);
  const base = path.basename(candidate, ext);
  for (let index = 0; index < 10000; index += 1) {
    const suffix = index === 0 ? '' : ` (${index})`;
    const target = path.join(dir, `${base}${suffix}${ext}`);
    if (!fileExists(target)) return target;
  }
  throw new Error('可用文件名已耗尽，请更换保存位置');
}

/** 检测围栏代码块开关行（``` 或 ~~~），避免把代码块内的 # 当作标题或在其内部硬截断 */
function isFenceLine(line: string): boolean {
  return /^\s*(`{3,}|~{3,})/.test(line);
}

function updateFenceState(line: string, inCodeBlock: boolean): boolean {
  if (!isFenceLine(line)) return inCodeBlock;
  if (!inCodeBlock) return true;
  return false;
}

function headingLevel(line: string): 1 | 2 | 0 {
  if (/^\s*#{1}\s+\S/.test(line)) return 1;
  if (/^\s*#{2}\s+\S/.test(line)) return 2;
  return 0;
}

function headingText(line: string): string {
  return line.replace(/^\s*#{1,6}\s+/, '').replace(/\s*#+\s*$/, '').trim();
}

/**
 * 纯函数：按标题层级拆分文档正文（Markdown / TXT / 纯文本化 HTML）。
 * - 严格维护 inCodeBlock，绝不在围栏代码块内部切分；
 * - 首个标题前的非空内容保留为 `00-前言`；
 * - 每个分片生成安全文件名与序号。
 */
export function splitByHeading(
  text: string,
  level: 1 | 2,
  ext = '.md'
): SplitPart[] {
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const sections: { title: string; lines: string[] }[] = [];
  let current: { title: string; lines: string[] } | null = null;
  let inCodeBlock = false;

  for (const line of lines) {
    const wasInCode = inCodeBlock;
    inCodeBlock = updateFenceState(line, inCodeBlock);
    const isBoundary = !wasInCode && !inCodeBlock && headingLevel(line) > 0 && headingLevel(line) <= level;
    if (isBoundary) {
      if (current) sections.push(current);
      current = { title: headingText(line), lines: [line] };
    } else if (current) {
      current.lines.push(line);
    } else if (line.trim()) {
      // 首个标题前的前言
      current = { title: '前言', lines: [line] };
    }
  }
  if (current) sections.push(current);

  const parts = sections
    .map(section => ({ title: section.title, content: section.lines.join('\n').trim() }))
    .filter(part => part.content.length > 0);

  if (parts.length === 0) return [];

  const hasPreamble = parts[0].title === '前言' && headingLevel(parts[0].content.split('\n')[0]) === 0;
  return parts.map((part, index) => {
    const prefix = hasPreamble && index === 0
      ? '00-前言'
      : `${String(hasPreamble ? index : index + 1).padStart(2, '0')}-${sanitizeDocFilename(part.title)}`;
    return {
      index,
      filename: `${prefix}${ext}`,
      title: part.title,
      content: part.content
    };
  });
}

/**
 * 纯函数：按字数或段落数拆分。
 * 严格在段落/行边界切分，绝不在围栏代码块内部或句子中间硬截断。
 */
export function splitByBudget(
  text: string,
  mode: Exclude<DocSplitMode, { kind: 'heading' }>,
  ext = '.md'
): SplitPart[] {
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const chunks: string[][] = [];
  let current: string[] = [];
  let inCodeBlock = false;
  let currentChars = 0;
  let currentParagraphs = 0;

  const flush = () => {
    const content = current.join('\n').trim();
    if (content) chunks.push(current);
    current = [];
    currentChars = 0;
    currentParagraphs = 0;
  };

  // 以空行为段落边界，同时以围栏代码块作为不可拆分的原子块
  const blocks: { lines: string[]; isCode: boolean }[] = [];
  let block: string[] = [];
  let blockCode = false;
  for (const line of lines) {
    const wasInCode = inCodeBlock;
    inCodeBlock = updateFenceState(line, inCodeBlock);
    if (block.length === 0) blockCode = inCodeBlock || wasInCode;
    block.push(line);
    if (!inCodeBlock && !wasInCode && line.trim() === '') {
      blocks.push({ lines: block, isCode: blockCode });
      block = [];
      blockCode = false;
    }
  }
  if (block.length > 0) blocks.push({ lines: block, isCode: blockCode });

  const limit = mode.kind === 'chars' ? Math.max(200, mode.maxChars) : Math.max(1, mode.maxParagraphs);
  for (const item of blocks) {
    const chars = item.lines.join('\n').length;
    const paragraphs = item.lines.some(l => l.trim()) ? 1 : 0;
    const wouldExceed = mode.kind === 'chars'
      ? currentChars + chars > limit && currentChars > 0
      : currentParagraphs + paragraphs > limit && currentParagraphs > 0;
    // flush 只在完整块（含整个围栏代码块）边界发生，绝不在代码块内部切分
    if (wouldExceed) flush();
    current.push(...item.lines);
    currentChars += chars;
    currentParagraphs += paragraphs;
  }
  flush();

  return chunks.map((linesChunk, index) => {
    const content = linesChunk.join('\n').trim();
    const firstHeading = linesChunk.find(l => headingLevel(l) > 0);
    const title = firstHeading ? headingText(firstHeading) : `第 ${index + 1} 部分`;
    return {
      index,
      filename: `${String(index + 1).padStart(2, '0')}-${sanitizeDocFilename(title)}${ext}`,
      title,
      content
    };
  });
}

export function splitDocumentText(text: string, mode: DocSplitMode, ext = '.md'): SplitPart[] {
  if (mode.kind === 'heading') return splitByHeading(text, mode.level, ext);
  return splitByBudget(text, mode, ext);
}

/** 生成总目录（TOC），锚点采用 GitHub 风格 slug */
export function buildToc(parts: { title: string; filename?: string }[]): string {
  const lines = ['## 目录', ''];
  parts.forEach((part, index) => {
    const label = part.filename ? `${part.title}（${part.filename}）` : part.title;
    lines.push(`${index + 1}. ${label}`);
  });
  return lines.join('\n');
}

/**
 * 纯函数：多文档按序合并，可选分隔线/分页、文件名作一级标题、自动生成 TOC。
 */
export function mergeDocumentsText(inputs: MergeInput[], options: MergeOptions = {}): string {
  const sections: string[] = [];
  const tocEntries: { title: string; filename: string }[] = [];

  inputs.forEach((input, index) => {
    const title = options.filenameAsHeading
      ? sanitizeDocFilename(path.basename(input.name, path.extname(input.name)), `文档 ${index + 1}`)
      : '';
    if (title) {
      sections.push(`# ${title}`);
      tocEntries.push({ title, filename: input.name });
    } else {
      tocEntries.push({ title: path.basename(input.name, path.extname(input.name)) || `文档 ${index + 1}`, filename: input.name });
    }
    sections.push(input.content.trim());
    if (options.separator === 'hr' && index < inputs.length - 1) sections.push('---');
    if (options.separator === 'pagebreak' && index < inputs.length - 1) sections.push('<!-- pagebreak -->');
  });

  const header = options.title ? [`# ${options.title}`, ''] : [];
  const toc = options.generateToc ? [buildToc(tocEntries), ''] : [];
  return [...header, ...toc, ...sections].join('\n\n').trim() + '\n';
}

/** 将单个源文件按策略拆分并写出到 outputDir（自动防覆盖），返回实际写入路径 */
export async function splitDocumentFile(
  filePath: string,
  outputDir: string,
  mode: DocSplitMode
): Promise<string[]> {
  const extracted = await extractDocText(filePath);
  const ext = path.extname(filePath).toLowerCase() || '.txt';
  const outputExt = ext === '.markdown' ? '.md' : ext;
  const parts = splitDocumentText(extracted.text, mode, outputExt);
  fs.mkdirSync(outputDir, { recursive: true });
  return parts.map(part => {
    const target = findAvailableOutputPath(path.join(outputDir, part.filename));
    fs.writeFileSync(target, part.content, 'utf-8');
    return target;
  });
}

/** 将多个源文件按序合并并写出（自动防覆盖），返回实际写入路径 */
export async function mergeDocumentFiles(
  filePaths: string[],
  outputPath: string,
  options: MergeOptions = {}
): Promise<string> {
  const inputs: MergeInput[] = [];
  for (const filePath of filePaths) {
    const extracted = await extractDocText(filePath);
    inputs.push({ name: path.basename(filePath), content: extracted.text });
  }
  const merged = mergeDocumentsText(inputs, options);
  const target = findAvailableOutputPath(outputPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, merged, 'utf-8');
  return target;
}
