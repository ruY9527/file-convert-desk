/**
 * v4.9 阶段 2：文本与 OCR 多维清洗工坊（Text Cleaner）。
 * 100% 离线、纯 TS 零依赖：针对 OCR 结果、PDF 复制断行、字幕稿与日志提供一站式清洗。
 */

export interface TextCleanOptions {
  trimLines?: boolean;
  removeEmptyLines?: boolean;
  deduplicateLines?: boolean;
  mergeWrappedLines?: boolean;
  normalizePunctuation?: 'halfwidth' | 'fullwidth' | 'none';
  sortLines?: 'none' | 'asc' | 'desc' | 'numeric-asc';
  lineEnding?: 'lf' | 'crlf';
}

export interface TextCleanResult {
  output: string;
  inputLines: number;
  outputLines: number;
  removedLines: number;
  inputChars: number;
  outputChars: number;
}

const FULL_TO_HALF: Record<string, string> = {
  '，': ',', '。': '.', '！': '!', '？': '?', '；': ';', '：': ':', '（': '(', '）': ')', '　': ' '
};
const HALF_TO_FULL: Record<string, string> = {
  ',': '，', '.': '。', '!': '！', '?': '？', ';': '；', ':': '：', '(': '（', ')': '）'
};

function replacePunct(text: string, mode: 'halfwidth' | 'fullwidth' | 'none'): string {
  if (mode === 'none') return text;
  const map = mode === 'halfwidth' ? FULL_TO_HALF : HALF_TO_FULL;
  return text.split('').map(ch => map[ch] ?? ch).join('');
}

/** 合并 PDF / OCR 复制产生的异常断行（保留句末标点与空行分段） */
function mergeBrokenLines(lines: string[]): string[] {
  const result: string[] = [];
  let buffer = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (buffer) {
        result.push(buffer);
        buffer = '';
      }
      result.push('');
      continue;
    }
    if (!buffer) {
      buffer = line;
    } else if (/[。！？.!?;；:：]$/.test(buffer)) {
      result.push(buffer);
      buffer = line;
    } else {
      const needSpace = /[A-Za-z0-9]$/.test(buffer) && /^[A-Za-z0-9]/.test(line);
      buffer += (needSpace ? ' ' : '') + line;
    }
  }
  if (buffer) result.push(buffer);
  return result;
}

/** 执行纯内存多维文本清洗 */
export function cleanTextContent(input: string, options: TextCleanOptions = {}): TextCleanResult {
  const normalized = (input || '').replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');
  const inputLines = rawLines.length;
  const inputChars = normalized.length;

  let lines = [...rawLines];
  if (options.trimLines) lines = lines.map(l => l.trim());
  if (options.deduplicateLines) {
    const seen = new Set<string>();
    lines = lines.filter(l => {
      if (!l.trim()) return true;
      if (seen.has(l)) return false;
      seen.add(l);
      return true;
    });
  }
  if (options.mergeWrappedLines) lines = mergeBrokenLines(lines);
  if (options.removeEmptyLines) lines = lines.filter(l => l.trim().length > 0);
  if (options.sortLines && options.sortLines !== 'none') {
    if (options.sortLines === 'asc') lines.sort((a, b) => a.localeCompare(b));
    else if (options.sortLines === 'desc') lines.sort((a, b) => b.localeCompare(a));
    else if (options.sortLines === 'numeric-asc') {
      lines.sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0));
    }
  }

  const eol = options.lineEnding === 'crlf' ? '\r\n' : '\n';
  let output = lines.join(eol);
  if (options.normalizePunctuation && options.normalizePunctuation !== 'none') {
    output = replacePunct(output, options.normalizePunctuation);
  }

  return {
    output,
    inputLines,
    outputLines: lines.length,
    removedLines: Math.max(0, inputLines - lines.length),
    inputChars,
    outputChars: output.length
  };
}
