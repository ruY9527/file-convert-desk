import * as fs from 'fs';
import * as path from 'path';
import { PdfTheme } from '../types';
import { isSafeUrl, sanitizeHtml } from './html-sanitize';

/** 富媒体渲染告警（进入体检报告，不阻断转换） */
export interface RichWarning {
  code: 'KATEX_ERROR' | 'MERMAID_ERROR' | 'MERMAID_TIMEOUT';
  message: string;
}

export interface RichRenderOptions {
  theme?: PdfTheme;
  /** 是否尝试渲染 Mermaid 流程图，默认 true */
  renderMermaid?: boolean;
  /** Mermaid 渲染超时（毫秒），默认 5000 */
  mermaidTimeoutMs?: number;
  /** 由主进程注入的隐藏 Chromium Mermaid → SVG 渲染器 */
  mermaidRenderer?: (code: string) => Promise<string>;
}

export interface RichRenderResult {
  /** 已清洗的 body HTML */
  html: string;
  /** 需内联到 <style> 的离线 CSS（KaTeX 字体 + 代码高亮） */
  css: string;
  warnings: RichWarning[];
}

/** 仅注册常用语言子集，避免全量 highlight.js 膨胀 */
const HLJS_LANGUAGES = [
  'javascript', 'typescript', 'python', 'java', 'go', 'rust', 'c', 'cpp',
  'sql', 'bash', 'json', 'yaml', 'xml', 'css', 'markdown', 'plaintext'
] as const;

let cachedKatexCss: string | null = null;
let globalMermaidRenderer: ((code: string) => Promise<string>) | undefined;

/** 由主进程注入全局 Mermaid 渲染器（不进入 IPC 序列化对象） */
export function setMermaidRenderer(renderer: ((code: string) => Promise<string>) | undefined): void {
  globalMermaidRenderer = renderer;
}

/** 读取 KaTeX CSS 并把字体内联为 data URI，确保 printToPDF 完全离线渲染 */
export function getKatexCss(): string {
  if (cachedKatexCss !== null) return cachedKatexCss;
  try {
    const cssPath = require.resolve('katex/dist/katex.min.css');
    const fontDir = path.join(path.dirname(cssPath), 'fonts');
    let css = fs.readFileSync(cssPath, 'utf-8');
    css = css.replace(/url\((['"]?)fonts\/([^)'"]+)\1\)/g, (_m, _q, file: string) => {
      const fontPath = path.join(fontDir, file);
      if (!fs.existsSync(fontPath)) return 'none';
      const ext = path.extname(file).toLowerCase();
      const mime = ext === '.woff2' ? 'font/woff2'
        : ext === '.woff' ? 'font/woff'
        : ext === '.ttf' ? 'font/ttf'
        : 'font/otf';
      return `url(data:${mime};base64,${fs.readFileSync(fontPath).toString('base64')})`;
    });
    cachedKatexCss = css;
  } catch {
    cachedKatexCss = '';
  }
  return cachedKatexCss;
}

/** 与主题匹配的代码高亮 token 配色（纯 CSS，零外部资源） */
export function getHighlightCss(theme: PdfTheme = 'clean'): string {
  const dark = theme === 'dark-code';
  return dark
    ? `.hljs{color:#d4d4d4}.hljs-keyword,.hljs-selector-tag,.hljs-built_in{color:#c586c0}.hljs-string,.hljs-attr{color:#ce9178}.hljs-number,.hljs-literal{color:#b5cea8}.hljs-title,.hljs-function .hljs-title{color:#dcdcaa}.hljs-comment,.hljs-quote{color:#6a9955;font-style:italic}.hljs-type,.hljs-class .hljs-title{color:#4ec9b0}.hljs-variable,.hljs-template-variable{color:#9cdcfe}`
    : `.hljs{color:#24292e}.hljs-keyword,.hljs-selector-tag,.hljs-built_in{color:#d73a49}.hljs-string,.hljs-attr{color:#032f62}.hljs-number,.hljs-literal{color:#005cc5}.hljs-title,.hljs-function .hljs-title{color:#6f42c1}.hljs-comment,.hljs-quote{color:#6a737d;font-style:italic}.hljs-type,.hljs-class .hljs-title{color:#22863a}.hljs-variable,.hljs-template-variable{color:#e36209}`;
}

/** 提取围栏代码块与行内代码区间，避免把其中的 $ 误当作数学公式 */
function findCodeRegions(markdown: string): [number, number][] {
  const regions: [number, number][] = [];
  const fenceRe = /^```[\s\S]*?^```/gm;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(markdown)) !== null) regions.push([m.index, m.index + m[0].length]);
  const inlineRe = /`[^`\n]+`/g;
  while ((m = inlineRe.exec(markdown)) !== null) {
    const start = m.index;
    if (!regions.some(([a, b]) => start >= a && start < b)) {
      regions.push([start, start + m[0].length]);
    }
  }
  return regions;
}

function inRegions(index: number, regions: [number, number][]): boolean {
  return regions.some(([a, b]) => index >= a && index < b);
}

interface Placeholder {
  token: string;
  kind: 'math' | 'mermaid';
  expr: string;
  displayMode: boolean;
}

/** 将数学公式与 mermaid 代码块替换为占位符，返回替换后的 markdown 与占位表 */
export function protectRichBlocks(markdown: string, renderMermaid: boolean): { text: string; placeholders: Placeholder[] } {
  const regions = findCodeRegions(markdown);
  const placeholders: Placeholder[] = [];
  let text = '';
  let i = 0;
  let seq = 0;

  while (i < markdown.length) {
    if (inRegions(i, regions)) {
      // 跳过受保护的代码区域（含 mermaid 围栏块）
      const region = regions.find(([a, b]) => i >= a && i < b)!;
      const block = markdown.slice(region[0], region[1]);
      if (renderMermaid && /^```mermaid\s*\n/i.test(block)) {
        const expr = block.replace(/^```mermaid\s*\n/i, '').replace(/```\s*$/, '').trim();
        const token = `FCDPLACEHOLDER${seq++}END`;
        placeholders.push({ token, kind: 'mermaid', expr, displayMode: true });
        text += `\n<div class="fcd-mermaid-placeholder">${token}</div>\n`;
      } else {
        text += block;
      }
      i = region[1];
      continue;
    }

    // 块级公式 $$...$$
    if (markdown.startsWith('$$', i)) {
      const end = markdown.indexOf('$$', i + 2);
      if (end > i + 2) {
        const expr = markdown.slice(i + 2, end).trim();
        const token = `FCDPLACEHOLDER${seq++}END`;
        placeholders.push({ token, kind: 'math', expr, displayMode: true });
        text += `\n<div class="fcd-math-placeholder">${token}</div>\n`;
        i = end + 2;
        continue;
      }
    }

    // 行内公式 $...$（要求首尾非空白且不在转义后）
    if (markdown[i] === '$' && markdown[i + 1] !== '$' && markdown[i - 1] !== '\\') {
      let end = i + 1;
      while (end < markdown.length) {
        if (markdown[end] === '\\') { end += 2; continue; }
        if (markdown[end] === '$' && end > i + 1 && !/\s/.test(markdown[end - 1])) break;
        if (markdown[end] === '\n') { end = -1; break; }
        end++;
      }
      if (end > i + 1) {
        const expr = markdown.slice(i + 1, end).trim();
        const token = `FCDPLACEHOLDER${seq++}END`;
        placeholders.push({ token, kind: 'math', expr, displayMode: false });
        text += token;
        i = end + 1;
        continue;
      }
    }

    text += markdown[i];
    i++;
  }
  return { text, placeholders };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 渲染 Markdown 为富媒体 HTML，数学公式/代码高亮/Mermaid 全部离线 */
export async function renderRichMarkdown(
  markdown: string,
  options: RichRenderOptions = {}
): Promise<RichRenderResult> {
  const theme = options.theme || 'clean';
  const renderMermaid = options.renderMermaid !== false;
  const mermaidRenderer = options.mermaidRenderer ?? globalMermaidRenderer;
  const warnings: RichWarning[] = [];
  const { text, placeholders } = protectRichBlocks(markdown, renderMermaid);

  const MarkdownIt = (await import('markdown-it')).default;
  const md = new MarkdownIt({ html: true, linkify: true, typographer: true });
  md.validateLink = isSafeUrl;

  // highlight.js 常用语言子集按需加载
  try {
    const hljs = (await import('highlight.js/lib/core')).default;
    const langLoaders: Record<string, () => Promise<any>> = {
      javascript: () => import('highlight.js/lib/languages/javascript'),
      typescript: () => import('highlight.js/lib/languages/typescript'),
      python: () => import('highlight.js/lib/languages/python'),
      java: () => import('highlight.js/lib/languages/java'),
      go: () => import('highlight.js/lib/languages/go'),
      rust: () => import('highlight.js/lib/languages/rust'),
      c: () => import('highlight.js/lib/languages/c'),
      cpp: () => import('highlight.js/lib/languages/cpp'),
      sql: () => import('highlight.js/lib/languages/sql'),
      bash: () => import('highlight.js/lib/languages/bash'),
      json: () => import('highlight.js/lib/languages/json'),
      yaml: () => import('highlight.js/lib/languages/yaml'),
      xml: () => import('highlight.js/lib/languages/xml'),
      css: () => import('highlight.js/lib/languages/css'),
      markdown: () => import('highlight.js/lib/languages/markdown'),
      plaintext: () => import('highlight.js/lib/languages/plaintext')
    };
    for (const name of HLJS_LANGUAGES) {
      if (name in langLoaders) hljs.registerLanguage(name, (await langLoaders[name]()).default);
    }
    md.options.highlight = (str: string, lang: string): string => {
      const normalized = (lang || '').toLowerCase().split(/\s+/)[0];
      const alias = normalized === 'js' ? 'javascript' : normalized === 'ts' ? 'typescript'
        : normalized === 'py' ? 'python' : normalized === 'sh' || normalized === 'shell' ? 'bash'
        : normalized === 'html' ? 'xml' : normalized === 'yml' ? 'yaml' : normalized;
      if (alias && hljs.getLanguage(alias)) {
        return `<pre class="hljs"><code class="language-${escapeHtml(alias)}">${hljs.highlight(str, { language: alias, ignoreIllegals: true }).value}</code></pre>`;
      }
      return `<pre><code>${escapeHtml(str)}</code></pre>`;
    };
  } catch {
    // 高亮不可用时退回纯文本代码块，不影响转换
  }

  let html = sanitizeHtml(md.render(text));
  let hasMath = false;
  let hasMermaid = false;
  const replacements = new Map<string, string>();

  for (const p of placeholders) {
    if (p.kind === 'math') {
      hasMath = true;
      try {
        const katex = await import('katex');
        const rendered = katex.default.renderToString(p.expr, {
          displayMode: p.displayMode,
          throwOnError: false,
          trust: false,
          strict: false
        });
        replacements.set(p.token, rendered);
      } catch {
        replacements.set(p.token, `<code>${escapeHtml(p.expr)}</code>`);
        warnings.push({ code: 'KATEX_ERROR', message: `公式渲染失败：${p.expr.slice(0, 40)}` });
      }
    } else if (p.kind === 'mermaid') {
      hasMermaid = true;
      const fallback = `<pre class="fcd-mermaid-fallback"><code>${escapeHtml(p.expr)}</code></pre>`;
      if (!mermaidRenderer) {
        replacements.set(p.token, fallback);
        warnings.push({ code: 'MERMAID_ERROR', message: '当前环境不支持 Mermaid 渲染，已保留原始流程图代码' });
        continue;
      }
      try {
        const timeout = options.mermaidTimeoutMs ?? 5000;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const svg = await Promise.race([
          mermaidRenderer(p.expr),
          new Promise<string>((_, reject) => {
            timer = setTimeout(() => reject(new Error('MERMAID_TIMEOUT')), timeout);
          })
        ]).finally(() => { if (timer) clearTimeout(timer); });
        // 仅允许安全的 SVG，移除可执行元素与内联事件
        const cleanSvg = sanitizeHtml(svg);
        if (!/<svg[\s>]/i.test(cleanSvg)) throw new Error('INVALID_SVG');
        replacements.set(p.token, `<div class="fcd-mermaid">${cleanSvg}</div>`);
      } catch (err) {
        replacements.set(p.token, fallback);
        const isTimeout = err instanceof Error && err.message === 'MERMAID_TIMEOUT';
        warnings.push({
          code: isTimeout ? 'MERMAID_TIMEOUT' : 'MERMAID_ERROR',
          message: isTimeout ? 'Mermaid 流程图渲染超时，已保留原始代码' : 'Mermaid 语法错误或渲染失败，已保留原始代码'
        });
      }
    }
  }

  for (const [token, value] of replacements) {
    html = html.split(token).join(value);
  }

  const cssParts = [getHighlightCss(theme)];
  if (hasMath) cssParts.push(getKatexCss());
  if (hasMermaid) cssParts.push('.fcd-mermaid svg{max-width:100%;height:auto}.fcd-mermaid-placeholder{display:block}');

  return { html, css: cssParts.filter(Boolean).join('\n'), warnings };
}
