import { BrowserWindow } from 'electron';
import { ConversionOptions } from '../types';

const MARGIN_INCHES: Record<NonNullable<ConversionOptions['margins']>, number> = {
  narrow: 0.5,
  normal: 1,
  wide: 1.5
};

/**
 * 在隐藏的 BrowserWindow 中加载打印用 HTML，并调用 Electron 原生接口输出真正的 PDF。
 * 窗口始终在 finally 中销毁，避免多次转换后资源泄漏。
 */
export async function renderHtmlToPdf(html: string, options?: ConversionOptions): Promise<Buffer> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      javascript: false,
      nodeIntegration: false,
      webSecurity: true
    }
  });

  try {
    await new Promise<void>((resolve, reject) => {
      win.webContents.once('did-finish-load', () => resolve());
      win.webContents.once('did-fail-load', (_event, _code, description) => {
        reject(new Error(`PDF 页面加载失败：${description}`));
      });
      win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    });

    const margin = MARGIN_INCHES[options?.margins || 'normal'];
    return await win.webContents.printToPDF({
      pageSize: options?.pageSize === 'Letter' ? 'Letter' : 'A4',
      landscape: options?.pageOrientation === 'landscape',
      printBackground: true,
      margins: { top: margin, bottom: margin, left: margin, right: margin }
    });
  } finally {
    win.destroy();
  }
}
