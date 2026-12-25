/**
 * v3.5：DOCX 段落跨 `<w:t>` run 文本替换工具。
 * Word 经常把一个占位符/关键词拆散在多个 run 中（如 `<w:t>{{</w:t><w:t>姓名</w:t><w:t>}}</w:t>`），
 * 直接在单个 `<w:t>` 上做替换会遗漏。这里按 `<w:p>` 段落合并全部 `<w:t>` 文本定位命中，
 * 再把替换结果写回首个 run、清空被拆散的后续 run，保留原有 rPr 样式（字体/字号/加粗）。
 * 仅处理文本节点，绝不引入新标签或表达式求值。
 */
export interface TextReplacement {
  /** 相对段落合并文本的起始偏移（0-based，含） */
  start: number;
  /** 相对段落合并文本的结束偏移（不含） */
  end: number;
  /** 替换后的原始文本（写入 XML 时统一做实体转义） */
  value: string;
}

export function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function decodeXmlText(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

interface TextRun {
  index: number;
  full: string;
  openTag: string;
  text: string;
  start: number;
  end: number;
}

function parseRuns(paragraphXml: string): { runs: TextRun[]; combined: string } {
  const runs: TextRun[] = [];
  const re = /<w:t(\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
  let offset = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(paragraphXml)) !== null) {
    const text = decodeXmlText(match[2]);
    runs.push({
      index: match.index,
      full: match[0],
      openTag: `<w:t${match[1] || ''}>`,
      text,
      start: offset,
      end: offset + text.length
    });
    offset += text.length;
  }
  return { runs, combined: runs.map(run => run.text).join('') };
}

function ensureSpacePreserve(openTag: string, text: string): string {
  if (/(^\s)|(\s$)/.test(text) && !/xml:space\s*=/.test(openTag)) {
    return openTag.replace(/>$/, ' xml:space="preserve">');
  }
  return openTag;
}

/** 合并段落内全部 `<w:t>` 文本（已解码实体）；用于占位符抽取与预览 */
export function paragraphRunsText(paragraphXml: string): string {
  return parseRuns(paragraphXml).combined;
}

/** 将段落内全部 `<w:p>` 替换为仅文本读取后的段落内容列表 */
export function extractParagraphTexts(xml: string): string[] {
  const texts: string[] = [];
  const re = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    texts.push(paragraphRunsText(match[0]));
  }
  return texts;
}

/**
 * 对单个段落应用替换：按偏移从后往前写回，跨 run 命中时值写入首个 run、末个 run 保留后缀。
 * 返回更新后的段落 XML 与实际应用的替换数。
 */
export function applyReplacementsToParagraphXml(
  paragraphXml: string,
  replacements: TextReplacement[]
): { xml: string; applied: number } {
  if (!Array.isArray(replacements) || replacements.length === 0) return { xml: paragraphXml, applied: 0 };
  const { runs, combined } = parseRuns(paragraphXml);
  if (runs.length === 0) return { xml: paragraphXml, applied: 0 };

  const sorted = replacements
    .filter(r => r && Number.isFinite(r.start) && Number.isFinite(r.end)
      && r.start >= 0 && r.end >= r.start && r.end <= combined.length)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  // 过滤重叠替换，保证偏移映射一一对应
  const valid: TextReplacement[] = [];
  let lastEnd = -1;
  for (const repl of sorted) {
    if (repl.start < lastEnd) continue;
    if (repl.end === repl.start) continue;
    valid.push(repl);
    lastEnd = repl.end;
  }
  if (valid.length === 0) return { xml: paragraphXml, applied: 0 };

  const nextTexts = runs.map(run => run.text);
  for (let i = valid.length - 1; i >= 0; i -= 1) {
    const repl = valid[i];
    let firstIdx = -1;
    let lastIdx = -1;
    for (let r = 0; r < runs.length; r += 1) {
      const run = runs[r];
      if (run.text.length === 0) continue;
      if (firstIdx < 0 && repl.start >= run.start && repl.start < run.end) firstIdx = r;
      if (repl.end > run.start && repl.end <= run.end) { lastIdx = r; break; }
    }
    if (firstIdx < 0 || lastIdx < 0 || lastIdx < firstIdx) continue;
    // 从后往前处理：同一 run 内已应用的靠后替换会保留在 nextTexts 中，这里基于当前值切片
    const prefix = nextTexts[firstIdx].slice(0, repl.start - runs[firstIdx].start);
    const suffix = nextTexts[lastIdx].slice(repl.end - runs[lastIdx].start);
    if (firstIdx === lastIdx) {
      nextTexts[firstIdx] = `${prefix}${repl.value}${suffix}`;
    } else {
      nextTexts[firstIdx] = `${prefix}${repl.value}`;
      for (let r = firstIdx + 1; r < lastIdx; r += 1) nextTexts[r] = '';
      nextTexts[lastIdx] = suffix;
    }
  }

  let result = '';
  let cursor = 0;
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i];
    result += paragraphXml.slice(cursor, run.index);
    result += ensureSpacePreserve(run.openTag, nextTexts[i]) + escapeXmlText(nextTexts[i]) + '</w:t>';
    cursor = run.index + run.full.length;
  }
  result += paragraphXml.slice(cursor);
  return { xml: result, applied: valid.length };
}

/**
 * 遍历 XML 中全部 `<w:p>` 段落，按回调为每个段落返回替换列表并应用。
 * 回调入参为段落合并后的纯文本（已解码实体）。
 */
export function replaceInDocxXml(
  xml: string,
  buildReplacements: (paragraphText: string) => TextReplacement[]
): { xml: string; applied: number } {
  let applied = 0;
  const re = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  const out = xml.replace(re, paragraphXml => {
    const text = paragraphRunsText(paragraphXml);
    if (!text) return paragraphXml;
    const replacements = buildReplacements(text);
    if (!replacements || replacements.length === 0) return paragraphXml;
    const result = applyReplacementsToParagraphXml(paragraphXml, replacements);
    applied += result.applied;
    return result.xml;
  });
  return { xml: out, applied };
}
