/**
 * 字幕与逐字稿转换（v3.1 阶段 1）：.srt ↔ .vtt（含时间轴整体偏移钳位），
 * 以及导出 TXT / MD / DOCX / PDF / HTML 可读文稿。纯 JS 零新依赖。
 */
import { ConversionOptions, PdfHtmlOutput } from '../types';
import { readTextWithEncoding } from './text-encoding';
import { buildPdfHtml } from './pdf-styles';
import { HTMLConverter } from './html-converter';

export interface SubtitleCue {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

export interface SubtitleTranscriptOptions {
  /** 是否去掉时间轴标签，默认 true */
  stripTimestamps?: boolean;
  /** 是否按句末标点合并为自然段，默认 true */
  mergeSentences?: boolean;
}

const SENTENCE_END = /[。！？!?.]["'”’）)\]]*$/;

/** 解析 SRT（HH:MM:SS,mmm）或 VTT（HH:MM:SS.mmm / MM:SS.mmm）时间戳为毫秒 */
export function parseSubtitleTimestamp(value: string): number | null {
  const clean = value.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map(part => Number(part));
  if (nums.some(n => !Number.isFinite(n) || n < 0)) return null;
  const seconds = parts.length === 3
    ? nums[0] * 3600 + nums[1] * 60 + nums[2]
    : nums[0] * 60 + nums[1];
  return Math.round(seconds * 1000);
}

/** 格式化毫秒为 SRT / VTT 时间戳；负值钳位到 0 */
export function formatSubtitleTimestamp(ms: number, style: 'srt' | 'vtt'): string {
  const total = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor((total % 3600000) / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  const pad = (n: number, len: number) => String(n).padStart(len, '0');
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}${style === 'srt' ? ',' : '.'}${pad(millis, 3)}`;
}

/** 剥离 VTT 内联样式标签与 HTML 实体，保留纯文本 */
export function stripSubtitleMarkup(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&(?:#39|apos);/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const point = Number(code);
      return point > 0 && point <= 0x10FFFF ? String.fromCodePoint(point) : '';
    })
    .trim();
}

/** 解析 .srt / .vtt 文本为统一字幕条集合 */
export function parseSubtitles(raw: string): SubtitleCue[] {
  const normalized = raw.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const rawBlocks = normalized.split(/\n\s*\n/);
  const cues: SubtitleCue[] = [];

  for (const block of rawBlocks) {
    const lines = block.split('\n').map(line => line.trimEnd());
    const first = lines[0]?.trim() || '';
    // 跳过 WEBVTT 头、NOTE 注释、STYLE / REGION 元数据块
    if (/^WEBVTT\b/i.test(first) || /^(?:NOTE|STYLE|REGION)\b/i.test(first)) continue;

    for (let i = 0; i < lines.length; i += 1) {
      const match = lines[i].trim().match(/^([\d:.,]+)\s*-->\s*([\d:.,]+)/);
      if (!match) continue;
      const startMs = parseSubtitleTimestamp(match[1]);
      const endMs = parseSubtitleTimestamp(match[2]);
      if (startMs == null || endMs == null) continue;
      const textLines: string[] = [];
      for (let j = i + 1; j < lines.length; j += 1) {
        const line = stripSubtitleMarkup(lines[j]);
        if (line) textLines.push(line);
      }
      if (textLines.length > 0) {
        cues.push({ index: cues.length + 1, startMs, endMs, text: textLines.join('\n') });
      }
      break;
    }
  }
  return cues;
}

/** 对全部字幕时间轴施加整体偏移，结果严格钳位 >= 0ms */
export function applySubtitleOffset(cues: SubtitleCue[], offsetMs?: number): SubtitleCue[] {
  const offset = Number.isFinite(offsetMs) ? Math.round(offsetMs as number) : 0;
  if (offset === 0) return cues.map(cue => ({ ...cue }));
  return cues.map(cue => ({
    ...cue,
    startMs: Math.max(0, cue.startMs + offset),
    endMs: Math.max(0, cue.endMs + offset)
  }));
}

export function cuesToSrt(cues: SubtitleCue[]): string {
  return cues.map((cue, index) => [
    String(index + 1),
    `${formatSubtitleTimestamp(cue.startMs, 'srt')} --> ${formatSubtitleTimestamp(cue.endMs, 'srt')}`,
    cue.text
  ].join('\n')).join('\n\n') + '\n';
}

export function cuesToVtt(cues: SubtitleCue[]): string {
  const body = cues.map(cue => [
    `${formatSubtitleTimestamp(cue.startMs, 'vtt')} --> ${formatSubtitleTimestamp(cue.endMs, 'vtt')}`,
    cue.text
  ].join('\n')).join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

/** 智能连接中英文片段：仅两侧均为 ASCII 词字符时补空格 */
function joinText(left: string, right: string): string {
  if (!left) return right;
  if (!right) return left;
  const a = left[left.length - 1];
  const b = right[0];
  const asciiWord = /[0-9A-Za-z]/;
  return asciiWord.test(a) && asciiWord.test(b) ? `${left} ${right}` : `${left}${right}`;
}

/** 将字幕条目合并为可读自然段，可选保留 [HH:MM:SS] 时间戳标签 */
export function cuesToTranscript(
  cues: SubtitleCue[],
  opts: SubtitleTranscriptOptions = {}
): string[] {
  const stripTimestamps = opts.stripTimestamps !== false;
  const mergeSentences = opts.mergeSentences !== false;
  const entries = cues.map(cue => ({
    startMs: cue.startMs,
    text: cue.text.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()
  })).filter(entry => entry.text.length > 0);

  const paragraphs: { startMs: number; text: string }[] = [];
  if (mergeSentences) {
    const PARAGRAPH_MIN_LENGTH = 160;
    let current: { startMs: number; text: string } | null = null;
    for (const entry of entries) {
      if (!current) {
        current = { startMs: entry.startMs, text: entry.text };
      } else {
        current.text = joinText(current.text, entry.text);
      }
      // 仅在句末标点且已累积足够长度时断段，把零碎字幕合并为通顺自然段
      if (SENTENCE_END.test(entry.text) && current.text.length >= PARAGRAPH_MIN_LENGTH) {
        paragraphs.push(current);
        current = null;
      }
    }
    if (current) paragraphs.push(current);
  } else {
    paragraphs.push(...entries);
  }

  const label = (startMs: number) => `[${formatSubtitleTimestamp(startMs, 'vtt').slice(0, 8)}]`;
  return paragraphs.map(p => stripTimestamps ? p.text : `${label(p.startMs)} ${p.text}`);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class SubtitleConverter {
  /**
   * 转换字幕文件。
   * @param source 源格式 'srt' | 'vtt'
   * @param target 目标格式（srt / vtt / txt / md / docx / pdf / html）
   */
  async convert(
    inputPath: string,
    source: 'srt' | 'vtt',
    target: string,
    options: ConversionOptions
  ): Promise<Buffer | PdfHtmlOutput> {
    const raw = readTextWithEncoding(inputPath);
    const cues = applySubtitleOffset(parseSubtitles(raw), options.subtitleOffsetMs);
    if (cues.length === 0) throw new Error('没有解析到有效的字幕时间轴');

    if (target === 'srt') return Buffer.from(cuesToSrt(cues), 'utf-8');
    if (target === 'vtt') return Buffer.from(cuesToVtt(cues), 'utf-8');

    const paragraphs = cuesToTranscript(cues, {
      stripTimestamps: options.subtitleStripTimestamps,
      mergeSentences: options.subtitleMergeSentences
    });
    const htmlBody = paragraphs.map(p => `<p>${escapeHtml(p)}</p>`).join('\n');

    switch (target) {
      case 'txt':
        return Buffer.from(paragraphs.join('\n\n') + '\n', 'utf-8');
      case 'md':
        return Buffer.from(`# 字幕逐字稿\n\n${paragraphs.join('\n\n')}\n`, 'utf-8');
      case 'html':
        return Buffer.from(htmlBody, 'utf-8');
      case 'docx':
        return await new HTMLConverter().toDOCX(htmlBody, options);
      case 'pdf':
        return { kind: 'pdf-html', html: buildPdfHtml(htmlBody, options), options };
      default:
        throw new Error(`暂不支持将字幕转换为 ${target}`);
    }
  }
}
