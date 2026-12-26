/**
 * v5.1 阶段 1：Markdown 离线单文件 HTML 幻灯片编译器（MD Slides）。
 * 100% 离线、零新增依赖：复用 markdown-it 与 html-sanitize，
 * 支持 ←/→ 翻页、进度条、深浅色切换、全屏与打印 PDF 友好。
 */
import * as fs from 'fs';
import * as path from 'path';
import MarkdownIt from 'markdown-it';
import { sanitizeHtml } from './html-sanitize';

export interface MdSlidesOptions {
  markdown: string;
  title?: string;
  theme?: 'light' | 'dark';
}

export interface MdSlidesResult {
  html: string;
  slideCount: number;
}

function escapeHtml(text: string): string {
  return (text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 将以 --- 分隔的 Markdown 编译为单文件可离线翻页 HTML 幻灯片 */
export function compileMarkdownSlides(options: MdSlidesOptions): MdSlidesResult {
  const md = new MarkdownIt({ html: false, linkify: true });
  const rawSlides = (options.markdown || '')
    .replace(/\r\n?/g, '\n')
    .split(/^\s*---\s*$/m)
    .map(s => s.trim())
    .filter(Boolean);

  if (rawSlides.length === 0) {
    rawSlides.push('# Empty Deck');
  }

  const title = escapeHtml(options.title?.trim() || 'Markdown Slides');
  const darkClass = options.theme === 'dark' ? ' class="dark"' : '';
  const slidesHtml = rawSlides
    .map((src, idx) => `<section class="slide${idx === 0 ? ' active' : ''}" data-idx="${idx}">${sanitizeHtml(md.render(src))}</section>`)
    .join('\n');

  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>${title}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;height:100vh;overflow:hidden}
body.dark{background:#0f172a;color:#e2e8f0}
.deck{height:100vh;display:flex;align-items:center;justify-content:center;padding:48px}
.slide{display:none;max-width:960px;width:100%;font-size:1.35rem;line-height:1.65}
.slide.active{display:block}
.slide h1{font-size:2.4rem;margin:0 0 16px}.slide h2{font-size:1.9rem;margin:0 0 14px}
.slide pre{background:rgba(15,23,42,.08);padding:14px;border-radius:8px;overflow:auto}
body.dark .slide pre{background:rgba(255,255,255,.08)}
.bar{position:fixed;bottom:0;left:0;right:0;height:4px;background:rgba(100,116,139,.2)}
.bar>i{display:block;height:100%;background:#2563eb;transition:width .2s}
.hud{position:fixed;bottom:14px;right:18px;font-size:13px;opacity:.75;display:flex;gap:8px;align-items:center}
@media print{.hud,.bar{display:none}.slide{display:block;page-break-after:always;padding:40px}}
</style></head><body${darkClass}><main class="deck">${slidesHtml}</main>
<div class="bar"><i id="prog"></i></div>
<div class="hud"><button onclick="go(-1)">←</button><span id="num">1 / ${rawSlides.length}</span><button onclick="go(1)">→</button><button onclick="document.body.classList.toggle('dark')">◐</button></div>
<script>
const slides=[...document.querySelectorAll('.slide')];let i=0;
function show(n){i=Math.max(0,Math.min(slides.length-1,n));slides.forEach((s,idx)=>s.classList.toggle('active',idx===i));document.getElementById('num').textContent=(i+1)+' / '+slides.length;document.getElementById('prog').style.width=((i+1)/slides.length*100)+'%';}
function go(d){show(i+d);}
document.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key===' ')go(1);else if(e.key==='ArrowLeft')go(-1);else if(e.key==='f'||e.key==='F'){document.documentElement.requestFullscreen?.();}});
show(0);
</script></body></html>`;

  return { html, slideCount: rawSlides.length };
}

/** 将 Markdown 文件编译并写出为单文件离线 HTML 幻灯片 */
export function buildMarkdownSlidesFile(
  inputPath: string,
  outputPath: string,
  title?: string,
  theme: 'light' | 'dark' = 'light'
): MdSlidesResult & { outputPath: string } {
  const src = path.resolve(inputPath);
  const dst = path.resolve(outputPath);
  if (!fs.existsSync(src)) throw new Error(`找不到 Markdown 文件：${src}`);
  if (src === dst) throw new Error('输出路径不能与源文件相同，已拒绝覆盖');
  const markdown = fs.readFileSync(src, 'utf-8');
  const res = compileMarkdownSlides({ markdown, title: title || path.basename(src, path.extname(src)), theme });
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, res.html, 'utf-8');
  return { ...res, outputPath: dst };
}
