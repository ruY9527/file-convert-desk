import { BrowserWindow } from 'electron';
import { PdfWatermarkOptions } from '../types';

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * 借助隐藏 Chromium 窗口渲染透明 PNG 水印（原生支持中文，无需额外字体文件）。
 * 返回 PNG Buffer，交由 pdf-lib embedPng 叠加。
 */
export async function renderWatermarkPng(
  text: string,
  options: PdfWatermarkOptions
): Promise<Buffer> {
  const fontSize = options.fontSize ?? 36;
  const color = options.color || '#808080';
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 240,
    transparent: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      javascript: false,
      nodeIntegration: false,
      webSecurity: true
    }
  });
  try {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;padding:0;background:transparent;overflow:hidden}
      div{width:1200px;height:240px;display:flex;align-items:center;justify-content:center;
        font:${fontSize}px "Microsoft YaHei","PingFang SC",sans-serif;color:${color};
        white-space:nowrap;background:transparent}
    </style></head><body><div>${escapeHtml(text)}</div></body></html>`;
    await new Promise<void>((resolve, reject) => {
      win.webContents.once('did-finish-load', () => resolve());
      win.webContents.once('did-fail-load', (_e, _c, description) => reject(new Error(description)));
      win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    });
    return await win.webContents.capturePage().then(image => image.toPNG());
  } finally {
    win.destroy();
  }
}
