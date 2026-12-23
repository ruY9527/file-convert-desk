import { ConversionOptions, PdfTheme } from '../types';
import { sanitizeHtml } from './html-sanitize';

const MARGIN_INCHES: Record<NonNullable<ConversionOptions['margins']>, string> = {
  narrow: '0.5in',
  normal: '1in',
  wide: '1.5in'
};

/**
 * 内置 PDF 排版主题。纯 CSS 模板，不引入任何外部依赖或网络资源。
 */
const THEME_CSS: Record<PdfTheme, string> = {
  clean: `
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', Roboto, sans-serif; line-height: 1.6; color: #333; }
    h1, h2, h3, h4, h5, h6 { color: #222; margin: 1.4em 0 0.8em; font-weight: 600; }
    h1 { font-size: 2em; border-bottom: 1px solid #eaecef; padding-bottom: 0.3em; }
    h2 { font-size: 1.5em; border-bottom: 1px solid #eaecef; padding-bottom: 0.3em; }
    p { margin: 0 0 1em; }
    a { color: #0366d6; }
    code { background: #f6f8fa; padding: 0.2em 0.4em; border-radius: 3px; font-size: 85%; }
    pre { background: #f6f8fa; padding: 16px; border-radius: 6px; overflow-x: auto; }
    pre code { background: transparent; padding: 0; }
    blockquote { border-left: 4px solid #dfe2e5; padding: 0 1em; color: #6a737d; margin: 0 0 1em; }
    table { border-collapse: collapse; width: 100%; margin-bottom: 1em; }
    th, td { border: 1px solid #dfe2e5; padding: 6px 13px; }
    th { background-color: #f6f8fa; }
    img { max-width: 100%; height: auto; }
    ul, ol { padding-left: 2em; margin-bottom: 1em; }
  `,
  academic: `
    body { font-family: Georgia, 'Times New Roman', 'Songti SC', 'SimSun', serif; line-height: 2; color: #111; font-size: 12pt; text-align: justify; }
    h1, h2, h3, h4, h5, h6 { color: #000; font-weight: 700; text-align: center; margin: 1.6em 0 1em; }
    h1 { font-size: 20pt; line-height: 1.4; }
    h2 { font-size: 16pt; }
    h3 { font-size: 14pt; text-align: left; }
    p { margin: 0 0 1em; text-indent: 2em; }
    a { color: #111; text-decoration: underline; }
    code { font-family: 'Courier New', monospace; font-size: 10pt; background: #f4f4f4; padding: 1px 3px; }
    pre { font-family: 'Courier New', monospace; font-size: 10pt; background: #f4f4f4; padding: 12px; border: 1px solid #ddd; white-space: pre-wrap; }
    pre code { background: transparent; padding: 0; }
    blockquote { border-left: 3px solid #999; padding-left: 1em; color: #444; margin: 1em 0; }
    table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 10pt; }
    th, td { border: 1px solid #333; padding: 6px 10px; }
    th { background: #eee; }
    img { max-width: 100%; height: auto; display: block; margin: 1em auto; }
    ul, ol { padding-left: 2em; margin-bottom: 1em; text-indent: 0; }
  `,
  'dark-code': `
    body { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, 'Courier New', monospace; line-height: 1.6; color: #d4d4d4; background: #1e1e1e; font-size: 11pt; }
    h1, h2, h3, h4, h5, h6 { color: #4ec9b0; margin: 1.4em 0 0.8em; font-weight: 600; }
    h1 { font-size: 1.8em; border-bottom: 1px solid #333; padding-bottom: 0.3em; }
    h2 { font-size: 1.4em; border-bottom: 1px solid #333; padding-bottom: 0.3em; }
    p { margin: 0 0 1em; }
    a { color: #569cd6; }
    code { background: #2d2d2d; color: #ce9178; padding: 0.2em 0.4em; border-radius: 3px; }
    pre { background: #252526; border: 1px solid #333; padding: 16px; border-radius: 6px; overflow-x: auto; }
    pre code { background: transparent; color: #d4d4d4; padding: 0; }
    blockquote { border-left: 4px solid #4ec9b0; padding: 0 1em; color: #9cdcfe; margin: 0 0 1em; }
    table { border-collapse: collapse; width: 100%; margin-bottom: 1em; }
    th, td { border: 1px solid #444; padding: 6px 13px; }
    th { background: #2d2d2d; color: #4ec9b0; }
    img { max-width: 100%; height: auto; }
    ul, ol { padding-left: 2em; margin-bottom: 1em; }
  `
};

/**
 * 清洗自定义 CSS：移除外部网络 @import / url() 与 </style> 闭合注入，保证离线安全。
 */
export function sanitizeCustomCss(css: string): string {
  if (!css || typeof css !== 'string') return '';
  return css
    .replace(/<\/style/gi, '')
    .replace(/@import[^;]*;/gi, '')
    .replace(/@import\s+url\([^)]*\)[^;]*;?/gi, '')
    .replace(/url\(\s*['"]?\s*(?:https?:)?\/\/[^)]*\)/gi, 'none')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .slice(0, 20000);
}

/** 生成统一的打印 HTML 文档；body 内容强制清洗后再注入 */
export function buildPdfHtml(bodyContent: string, options?: ConversionOptions, extraCss?: string): string {
  const theme: PdfTheme = options?.pdfTheme || 'clean';
  const pageSize = options?.pageSize === 'Letter' ? 'Letter' : 'A4';
  const margin = MARGIN_INCHES[options?.margins || 'normal'];
  const orientation = options?.pageOrientation === 'landscape' ? ' landscape' : '';

  // 移除文档自带 style，避免覆盖内置主题（主题是用户明确选择的排版）
  const cleanBody = sanitizeHtml(bodyContent).replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
  const custom = sanitizeCustomCss(options?.customCss || '');
  const injected = [extraCss || '', custom].filter(Boolean).join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<style>
@page { size: ${pageSize}${orientation}; margin: ${margin}; }
${THEME_CSS[theme]}
${injected}
</style>
</head>
<body>
${cleanBody}
</body>
</html>`;
}
