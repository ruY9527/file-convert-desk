import * as fs from 'fs';
import * as path from 'path';
import { extractDocText } from './doc-text';
import { findAvailableOutputPath } from './doc-split-merge';

/** 单份文档字数与阅读时长统计（中英混排口径，贴合 Word / 写作软件习惯） */
export interface DocStats {
  /** 中日韩统一表意文字字符数 */
  cjkChars: number;
  /** 连续拉丁字母/数字词数 */
  englishWords: number;
  /** 去除空白后的总字符数 */
  totalCharsNoSpace: number;
  /** cjkChars + englishWords */
  totalWordCount: number;
  /** 非空段落数 */
  paragraphs: number;
  /** 预计阅读分钟数，至少 1 分钟（空文档为 0） */
  estimatedMinutes: number;
}

export interface DocStatsItem {
  filePath: string;
  fileName: string;
  stats: DocStats;
  truncated?: boolean;
  error?: string;
}

export interface DocStatsSummary {
  items: DocStatsItem[];
  totals: DocStats;
  /** 成功统计的文档数 */
  succeeded: number;
  /** 统计失败的文档数 */
  failed: number;
}

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/g;
const ENGLISH_WORD_RE = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g;

export function countDocStats(text: string): DocStats {
  const normalized = text.replace(/\r\n?/g, '\n');
  const cjkChars = (normalized.match(CJK_RE) || []).length;
  const englishWords = (normalized.match(ENGLISH_WORD_RE) || []).length;
  const totalCharsNoSpace = normalized.replace(/\s+/g, '').length;
  const paragraphs = normalized.split(/\n\s*\n/).filter(part => part.trim().length > 0).length;
  const totalWordCount = cjkChars + englishWords;
  const estimatedMinutes = totalWordCount === 0
    ? 0
    : Math.max(1, Math.ceil(cjkChars / 300 + englishWords / 200));
  return {
    cjkChars,
    englishWords,
    totalCharsNoSpace,
    totalWordCount,
    paragraphs,
    estimatedMinutes
  };
}

function sumStats(items: DocStatsItem[]): DocStats {
  const totals = items.reduce((acc, item) => {
    acc.cjkChars += item.stats.cjkChars;
    acc.englishWords += item.stats.englishWords;
    acc.totalCharsNoSpace += item.stats.totalCharsNoSpace;
    acc.totalWordCount += item.stats.totalWordCount;
    acc.paragraphs += item.stats.paragraphs;
    acc.estimatedMinutes += item.stats.estimatedMinutes;
    return acc;
  }, { cjkChars: 0, englishWords: 0, totalCharsNoSpace: 0, totalWordCount: 0, paragraphs: 0, estimatedMinutes: 0 });
  return totals;
}

export async function analyzeDocuments(filePaths: string[]): Promise<DocStatsSummary> {
  const items: DocStatsItem[] = [];
  for (const filePath of filePaths) {
    const fileName = path.basename(filePath);
    try {
      const extracted = await extractDocText(filePath);
      items.push({
        filePath,
        fileName,
        stats: countDocStats(extracted.text),
        truncated: extracted.truncated
      });
    } catch (error) {
      items.push({
        filePath,
        fileName,
        stats: countDocStats(''),
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  const succeeded = items.filter(item => !item.error).length;
  return {
    items,
    totals: sumStats(items.filter(item => !item.error)),
    succeeded,
    failed: items.length - succeeded
  };
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 导出带 UTF-8 BOM 的 CSV，确保 Excel 直接打开中文不乱码 */
export function exportStatsCsv(summary: DocStatsSummary): string {
  const header = ['文件名', '中文字符', '英文词数', '总字数', '非空字符数', '段落数', '预计阅读(分钟)', '备注'];
  const rows = summary.items.map(item => [
    item.fileName,
    item.stats.cjkChars,
    item.stats.englishWords,
    item.stats.totalWordCount,
    item.stats.totalCharsNoSpace,
    item.stats.paragraphs,
    item.stats.estimatedMinutes,
    item.error ? `失败：${item.error}` : (item.truncated ? '内容已截断' : '')
  ]);
  rows.push([
    '合计',
    summary.totals.cjkChars,
    summary.totals.englishWords,
    summary.totals.totalWordCount,
    summary.totals.totalCharsNoSpace,
    summary.totals.paragraphs,
    summary.totals.estimatedMinutes,
    `共 ${summary.succeeded} 份`
  ]);
  const lines = [header, ...rows].map(row => row.map(csvCell).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/** 导出 Markdown 清单报告 */
export function exportStatsMarkdown(summary: DocStatsSummary, title = '批量字数统计报告'): string {
  const lines: string[] = [
    `# ${title}`,
    '',
    '| 文件名 | 中文字符 | 英文词数 | 总字数 | 非空字符数 | 段落数 | 预计阅读(分钟) | 备注 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |'
  ];
  for (const item of summary.items) {
    const note = item.error ? `失败：${item.error}` : (item.truncated ? '内容已截断' : '');
    lines.push(`| ${escapeMdCell(item.fileName)} | ${item.stats.cjkChars} | ${item.stats.englishWords} | ${item.stats.totalWordCount} | ${item.stats.totalCharsNoSpace} | ${item.stats.paragraphs} | ${item.stats.estimatedMinutes} | ${escapeMdCell(note)} |`);
  }
  lines.push(
    `| **合计** | **${summary.totals.cjkChars}** | **${summary.totals.englishWords}** | **${summary.totals.totalWordCount}** | **${summary.totals.totalCharsNoSpace}** | **${summary.totals.paragraphs}** | **${summary.totals.estimatedMinutes}** | 成功 ${summary.succeeded} / 失败 ${summary.failed} |`,
    ''
  );
  return lines.join('\n');
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** 把统计汇总写入指定文件（自动防覆盖） */
export function writeStatsExport(content: string, outputPath: string): string {
  const target = findAvailableOutputPath(outputPath);
  fs.writeFileSync(target, content, 'utf-8');
  return target;
}
