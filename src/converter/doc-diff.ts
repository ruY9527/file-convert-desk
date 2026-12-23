import { diffArrays, diffWords } from 'diff';
import { extractDocText, htmlToPlainText } from './doc-text';

export interface DiffSegment {
  value: string;
  added?: boolean;
  removed?: boolean;
}

export interface DiffLine {
  type: 'equal' | 'added' | 'removed' | 'modified';
  leftLineNo?: number;
  rightLineNo?: number;
  leftText?: string;
  rightText?: string;
  /** 词级差异片段（仅 modified 行填充） */
  segments?: DiffSegment[];
}

export interface DiffSummary {
  addedLines: number;
  removedLines: number;
  modifiedLines: number;
  unchangedLines: number;
}

export interface DiffOptions {
  /** 忽略首尾空白，默认开启 */
  ignoreTrim?: boolean;
  /** 忽略空行，默认关闭 */
  ignoreBlankLines?: boolean;
  /** 忽略大小写，默认关闭 */
  ignoreCase?: boolean;
  /** 性能保护行数上限，默认 20,000 */
  maxLines?: number;
}

export interface DocDiffResult {
  lines: DiffLine[];
  summary: DiffSummary;
  /** 超过性能保护上限时为 true，lines 为空 */
  truncated: boolean;
  warning?: string;
  leftLineCount: number;
  rightLineCount: number;
}

interface IndexedLine {
  text: string;
  cmp: string;
  no: number;
}

const DEFAULT_MAX_LINES = 20000;

export function normalizeDocLines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n');
}

function buildIndexedLines(text: string, options: DiffOptions): IndexedLine[] {
  const lines = normalizeDocLines(text);
  const result: IndexedLine[] = [];
  lines.forEach((raw, index) => {
    const cmp = options.ignoreTrim === false ? raw : raw.trim();
    const effective = options.ignoreCase ? cmp.toLowerCase() : cmp;
    if (options.ignoreBlankLines && effective.trim() === '') return;
    result.push({ text: raw, cmp: effective, no: index + 1 });
  });
  return result;
}

/** 对相邻 removed + added 行计算词级差异，生成高亮片段 */
function wordSegments(removed: string, added: string): DiffSegment[] {
  return diffWords(removed, added).map(part => ({
    value: part.value,
    added: part.added || undefined,
    removed: part.removed || undefined
  }));
}

export function computeLineDiff(
  leftText: string,
  rightText: string,
  options: DiffOptions = {}
): DocDiffResult {
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const leftRaw = normalizeDocLines(leftText);
  const rightRaw = normalizeDocLines(rightText);
  const left = buildIndexedLines(leftText, options);
  const right = buildIndexedLines(rightText, options);

  if (left.length > maxLines || right.length > maxLines) {
    return {
      lines: [],
      summary: { addedLines: 0, removedLines: 0, modifiedLines: 0, unchangedLines: 0 },
      truncated: true,
      warning: `文档超过 ${maxLines.toLocaleString()} 行，为避免界面卡顿已暂停对比，建议先精简或按段落拆分后再试。`,
      leftLineCount: leftRaw.length,
      rightLineCount: rightRaw.length
    };
  }

  const changes = diffArrays(
    left.map(l => l.cmp),
    right.map(l => l.cmp)
  );

  const lines: DiffLine[] = [];
  let li = 0;
  let ri = 0;

  const flushPair = (removed: DiffLine[], added: DiffLine[]) => {
    const pairs = Math.min(removed.length, added.length);
    for (let i = 0; i < pairs; i += 1) {
      const r = removed[i];
      const a = added[i];
      lines.push({
        type: 'modified',
        leftLineNo: r.leftLineNo,
        rightLineNo: a.rightLineNo,
        leftText: r.leftText,
        rightText: a.rightText,
        segments: wordSegments(r.leftText || '', a.rightText || '')
      });
    }
    for (let i = pairs; i < removed.length; i += 1) lines.push(removed[i]);
    for (let i = pairs; i < added.length; i += 1) lines.push(added[i]);
  };

  let pendingRemoved: DiffLine[] = [];

  for (const change of changes) {
    const values = change.value as string[];
    if (change.removed) {
      pendingRemoved = values.map(() => {
        const item = left[li++];
        return { type: 'removed' as const, leftLineNo: item.no, leftText: item.text };
      });
    } else if (change.added) {
      const added = values.map(() => {
        const item = right[ri++];
        return { type: 'added' as const, rightLineNo: item.no, rightText: item.text };
      });
      if (pendingRemoved.length > 0) {
        flushPair(pendingRemoved, added);
        pendingRemoved = [];
      } else {
        lines.push(...added);
      }
    } else {
      if (pendingRemoved.length > 0) {
        lines.push(...pendingRemoved);
        pendingRemoved = [];
      }
      values.forEach(() => {
        const l = left[li++];
        const r = right[ri++];
        lines.push({
          type: 'equal',
          leftLineNo: l.no,
          rightLineNo: r.no,
          leftText: l.text,
          rightText: r.text
        });
      });
    }
  }
  if (pendingRemoved.length > 0) lines.push(...pendingRemoved);

  const summary: DiffSummary = {
    addedLines: 0,
    removedLines: 0,
    modifiedLines: 0,
    unchangedLines: 0
  };
  for (const line of lines) {
    if (line.type === 'added') summary.addedLines += 1;
    else if (line.type === 'removed') summary.removedLines += 1;
    else if (line.type === 'modified') summary.modifiedLines += 1;
    else summary.unchangedLines += 1;
  }

  return {
    lines,
    summary,
    truncated: false,
    leftLineCount: leftRaw.length,
    rightLineCount: rightRaw.length
  };
}

/** 从两份文件路径提取纯文本并做差异对比（支持跨格式） */
export async function diffDocuments(
  leftPath: string,
  rightPath: string,
  options: DiffOptions = {}
): Promise<DocDiffResult> {
  const [left, right] = await Promise.all([extractDocText(leftPath), extractDocText(rightPath)]);
  return computeLineDiff(left.text, right.text, options);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSegmentsHtml(segments?: DiffSegment[]): string {
  if (!segments) return '';
  return segments.map(seg => {
    const cls = seg.added ? 'diff-add-word' : seg.removed ? 'diff-del-word' : '';
    return cls ? `<span class="${cls}">${escapeHtml(seg.value)}</span>` : escapeHtml(seg.value);
  }).join('');
}

/** 生成可离线打开、适配浅色打印的 HTML 差异报告 */
export function renderDiffReportHtml(
  result: DocDiffResult,
  leftName: string,
  rightName: string,
  title = '文档差异报告'
): string {
  const rows = result.lines.map(line => {
    if (line.type === 'equal') {
      return `<tr><td class="ln">${line.leftLineNo ?? ''}</td><td></td><td>${escapeHtml(line.leftText || '')}</td><td class="ln">${line.rightLineNo ?? ''}</td><td></td><td>${escapeHtml(line.rightText || '')}</td></tr>`;
    }
    if (line.type === 'modified') {
      return `<tr><td class="ln">${line.leftLineNo ?? ''}</td><td class="mark-mod">~</td><td class="bg-mod">${renderSegmentsHtml(line.segments)}</td><td class="ln">${line.rightLineNo ?? ''}</td><td class="mark-mod">~</td><td class="bg-mod">${escapeHtml(line.rightText || '')}</td></tr>`;
    }
    if (line.type === 'removed') {
      return `<tr><td class="ln">${line.leftLineNo ?? ''}</td><td class="mark-del">-</td><td class="bg-del">${escapeHtml(line.leftText || '')}</td><td class="ln"></td><td></td><td></td></tr>`;
    }
    return `<tr><td class="ln"></td><td></td><td></td><td class="ln">${line.rightLineNo ?? ''}</td><td class="mark-add">+</td><td class="bg-add">${escapeHtml(line.rightText || '')}</td></tr>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="zh"><head><meta charset="UTF-8"><title>${escapeHtml(title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #1f2937; background: #ffffff; margin: 24px; font-size: 12px; }
  h1 { font-size: 18px; margin: 0 0 8px; }
  .meta { color: #6b7280; margin-bottom: 16px; }
  .summary { display: flex; gap: 16px; margin-bottom: 16px; font-weight: 500; }
  .add { color: #15803d; } .del { color: #b91c1c; } .mod { color: #b45309; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { border: 1px solid #e5e7eb; padding: 3px 6px; vertical-align: top; word-break: break-word; white-space: pre-wrap; }
  th { background: #f3f4f6; text-align: left; }
  td.ln { width: 36px; text-align: right; color: #9ca3af; background: #f9fafb; }
  td:nth-child(2), td:nth-child(5) { width: 18px; text-align: center; }
  .bg-add { background: #dcfce7; } .bg-del { background: #fee2e2; } .bg-mod { background: #fef3c7; }
  .diff-add-word { background: #86efac; } .diff-del-word { background: #fca5a5; text-decoration: line-through; }
  .mark-add { color: #15803d; } .mark-del { color: #b91c1c; } .mark-mod { color: #b45309; }
  @media print { body { margin: 12mm; } }
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<div class="meta">原版本：${escapeHtml(leftName)} | 新版本：${escapeHtml(rightName)}</div>
<div class="summary">
  <span class="add">+ ${result.summary.addedLines} 新增行</span>
  <span class="del">- ${result.summary.removedLines} 删除行</span>
  <span class="mod">~ ${result.summary.modifiedLines} 修改行</span>
  <span>${result.summary.unchangedLines} 未变更行</span>
</div>
${result.warning ? `<p class="mod">${escapeHtml(result.warning)}</p>` : ''}
<table>
<thead><tr><th></th><th></th><th>${escapeHtml(leftName)}</th><th></th><th></th><th>${escapeHtml(rightName)}</th></tr></thead>
<tbody>
${rows}
</tbody></table>
</body></html>`;
}

export { htmlToPlainText };
