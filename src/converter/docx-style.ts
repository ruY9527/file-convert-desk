/**
 * DOCX 中文排版样式（v2.2 阶段 3）。
 * 首行缩进仅作用于普通正文段落，绝不作用于标题/列表/代码块。
 */
import { DocxStyleOptions } from '../types';

export type { DocxStyleOptions };

export interface DocxParagraphStyle {
  spacing?: { line: number };
  indent?: { firstLine: number };
}

export interface DocxRunStyle {
  font?: string;
  size?: number;
}

/** 归一化样式参数，过滤非法值 */
export function normalizeDocxStyle(style?: DocxStyleOptions): Required<DocxStyleOptions> {
  const fontSize = Number(style?.fontSize);
  const lineSpacing = Number(style?.lineSpacing);
  const indentChars = Number(style?.firstLineIndentChars);
  const fontFamily = (style?.fontFamily || '').trim();
  return {
    fontFamily: fontFamily.slice(0, 80),
    fontSize: Number.isFinite(fontSize) ? Math.max(8, Math.min(36, fontSize)) : 11,
    lineSpacing: Number.isFinite(lineSpacing) ? Math.max(1, Math.min(3, lineSpacing)) : 1.5,
    firstLineIndentChars: Number.isFinite(indentChars) ? Math.max(0, Math.min(6, Math.floor(indentChars))) : 0
  };
}

/** 生成 TextRun 通用字体与字号（docx 中 size 使用半磅） */
export function docxRunStyle(style?: DocxStyleOptions): DocxRunStyle {
  const s = normalizeDocxStyle(style);
  return {
    ...(s.fontFamily ? { font: s.fontFamily } : {}),
    size: Math.round(s.fontSize * 2)
  };
}

/**
 * 生成正文段落的行距与首行缩进。
 * 中文「N 字符」缩进按 1 字符 ≈ fontSize(pt) 换算为 twips：N * fontSize * 20。
 * 仅对正文段落调用本函数。
 */
export function docxBodyParagraphStyle(style?: DocxStyleOptions): DocxParagraphStyle {
  const s = normalizeDocxStyle(style);
  const result: DocxParagraphStyle = {
    spacing: { line: Math.round(s.lineSpacing * 240) }
  };
  if (s.firstLineIndentChars > 0) {
    result.indent = { firstLine: Math.round(s.firstLineIndentChars * s.fontSize * 20) };
  }
  return result;
}

/** 标题/列表/代码块段落：仅继承行距，不应用首行缩进 */
export function docxNonBodyParagraphStyle(style?: DocxStyleOptions): DocxParagraphStyle {
  const s = normalizeDocxStyle(style);
  return { spacing: { line: Math.round(s.lineSpacing * 240) } };
}
