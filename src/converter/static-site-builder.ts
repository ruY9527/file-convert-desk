/**
 * v4.9 阶段 3：离线静态知识库打包器（Static Site Builder）。
 * 100% 离线、零新增依赖：复用 markdown-it + html-sanitize + jszip，
 * 将多份 .md / .html 打包为可离线双击打开的静态文档站 .zip（侧边目录 + 即时搜索 + 深浅色切换）。
 */
import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';
import MarkdownIt from 'markdown-it';
import { sanitizeHtml } from './html-sanitize';

export interface StaticSiteOptions {
  inputPaths: string[];
  outputZipPath: string;
  siteTitle?: string;
}

export interface StaticSiteResult {
  outputZipPath: string;
  pageCount: number;
  pages: { slug: string; title: string }[];
}

function escapeHtml(text: string): string {
  return (text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function slugify(fileName: string, index: number): string {
  const base = path.basename(fileName, path.extname(fileName))
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-|-$/g, '');
  return base ? `${index + 1}-${base}` : `page-${index + 1}`;
}

/** 将多份 Markdown / HTML 文档打包为可离线浏览的静态知识库 ZIP */
export async function buildStaticSiteZip(options: StaticSiteOptions): Promise<StaticSiteResult> {
  if (!options.inputPaths || options.inputPaths.length === 0) {
    throw new Error('请至少提供一份 Markdown 或 HTML 文档');
  }
  const md = new MarkdownIt({ html: false, linkify: true });
  const siteTitle = options.siteTitle?.trim() || '离线知识库';
  const zip = new JSZip();
  const docs: { slug: string; title: string; html: string; plain: string }[] = [];

  for (let i = 0; i < options.inputPaths.length; i += 1) {
    const filePath = path.resolve(options.inputPaths[i]);
    if (!fs.existsSync(filePath)) continue;
    const ext = path.extname(filePath).toLowerCase();
    const raw = fs.readFileSync(filePath, 'utf-8');
    const title = path.basename(filePath, ext);
    const rendered = ext === '.html' || ext === '.htm' ? raw : md.render(raw);
    const safeHtml = sanitizeHtml(rendered);
    const plain = safeHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    docs.push({ slug: slugify(filePath, i), title, html: safeHtml, plain });
  }

  if (docs.length === 0) throw new Error('未找到有效的 Markdown / HTML 文档');

  const css = `body{margin:0;font-family:system-ui,sans-serif;display:flex;min-height:100vh;background:#f8fafc;color:#0f172a}
body.dark{background:#0f172a;color:#e2e8f0}
aside{width:260px;padding:16px;border-right:1px solid #cbd5e1;box-sizing:border-box}
body.dark aside{border-color:#334155}
main{flex:1;padding:32px;max-width:860px;line-height:1.7}
a{display:block;padding:6px 8px;color:inherit;text-decoration:none;border-radius:6px}
a:hover{background:rgba(59,130,246,0.12)}
input{width:100%;padding:6px 8px;margin:8px 0 12px;box-sizing:border-box}
button{padding:4px 10px;cursor:pointer}`;

  const navHtml = (activeSlug: string) =>
    docs.map(d => `<a href="${escapeHtml(d.slug)}.html"${d.slug === activeSlug ? ' style="font-weight:700"' : ''}>${escapeHtml(d.title)}</a>`).join('\n');

  const searchData = JSON.stringify(docs.map(d => ({ slug: d.slug, title: d.title, text: d.plain.slice(0, 4000) })));
  const clientJs = `const DATA=${searchData};
const inp=document.getElementById('q');
const nav=document.getElementById('nav');
if(inp&&nav){inp.addEventListener('input',()=>{const q=inp.value.trim().toLowerCase();nav.innerHTML=DATA.filter(d=>!q||d.title.toLowerCase().includes(q)||d.text.toLowerCase().includes(q)).map(d=>'<a href="'+d.slug+'.html">'+d.title+'</a>').join('');});}
function toggleTheme(){document.body.classList.toggle('dark');}`;

  zip.file('assets/style.css', css);
  zip.file('assets/search.js', clientJs);

  for (const d of docs) {
    const pageHtml = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>${escapeHtml(d.title)} - ${escapeHtml(siteTitle)}</title><link rel="stylesheet" href="assets/style.css"/></head>
<body><aside><strong>${escapeHtml(siteTitle)}</strong> <button onclick="toggleTheme()">◐</button><input id="q" placeholder="搜索..."/><nav id="nav">${navHtml(d.slug)}</nav></aside>
<main>${d.html}</main><script src="assets/search.js"></script></body></html>`;
    zip.file(`${d.slug}.html`, pageHtml);
  }

  const indexHtml = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>${escapeHtml(siteTitle)}</title><link rel="stylesheet" href="assets/style.css"/></head>
<body><aside><strong>${escapeHtml(siteTitle)}</strong> <button onclick="toggleTheme()">◐</button><input id="q" placeholder="搜索..."/><nav id="nav">${navHtml('')}</nav></aside>
<main><h1>${escapeHtml(siteTitle)}</h1><p>共 ${docs.length} 篇离线文档。点击左侧目录浏览，或使用输入框即时检索。</p></main><script src="assets/search.js"></script></body></html>`;
  zip.file('index.html', indexHtml);

  const outZip = path.resolve(options.outputZipPath);
  fs.mkdirSync(path.dirname(outZip), { recursive: true });
  fs.writeFileSync(outZip, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

  return {
    outputZipPath: outZip,
    pageCount: docs.length,
    pages: docs.map(d => ({ slug: d.slug, title: d.title }))
  };
}
