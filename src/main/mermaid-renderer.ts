import { BrowserWindow } from 'electron';
import * as fs from 'fs';

let cachedMermaidJs: string | null = null;

/** 读取随包附带的本地 mermaid.min.js，零 CDN、完全离线 */
function getMermaidScript(): string {
  if (cachedMermaidJs !== null) return cachedMermaidJs;
  try {
    const mermaidPath = require.resolve('mermaid/dist/mermaid.min.js');
    cachedMermaidJs = fs.readFileSync(mermaidPath, 'utf-8');
  } catch {
    cachedMermaidJs = '';
  }
  return cachedMermaidJs;
}

/**
 * 在隐藏 Chromium 上下文中将 Mermaid 代码渲染为静态矢量 SVG。
 * 语法错误时抛出，由 renderRichMarkdown 优雅降级为原始代码块并收集告警。
 * 无论成功或失败都在 finally 中 destroy() 隐藏窗口。
 */
export async function renderMermaidSvg(code: string): Promise<string> {
  const script = getMermaidScript();
  if (!script) throw new Error('Mermaid 本地资源不可用');

  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 800,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true
    }
  });
  try {
    await new Promise<void>((resolve, reject) => {
      win.webContents.once('did-finish-load', () => resolve());
      win.webContents.once('did-fail-load', (_e, _c, description) => reject(new Error(description)));
      win.loadURL('data:text/html;charset=utf-8,<html><head><meta charset="utf-8"></head><body></body></html>');
    });
    await win.webContents.executeJavaScript(script);
    const svg = await win.webContents.executeJavaScript(
      `(async () => {
        const m = window.mermaid;
        if (!m) throw new Error('mermaid unavailable');
        m.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default' });
        const code = ${JSON.stringify(code)};
        const id = 'fcd-mermaid-' + Date.now();
        const res = await m.render(id, code);
        return res.svg;
      })()`
    );
    if (typeof svg !== 'string' || !svg.trim()) throw new Error('Mermaid 未返回 SVG');
    return svg;
  } finally {
    win.destroy();
  }
}
