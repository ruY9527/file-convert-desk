import { BrowserWindow } from 'electron';
import { ConversionOptions } from '../types';
import { buildPrintHeaderFooter } from '../converter/print-header-footer';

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
    const hf = buildPrintHeaderFooter(options?.pdfHeaderFooter, {
      margins: options?.margins,
      title: options?.filename
    });
    return await win.webContents.printToPDF({
      pageSize: options?.pageSize === 'Letter' ? 'Letter' : 'A4',
      landscape: options?.pageOrientation === 'landscape',
      printBackground: true,
      displayHeaderFooter: hf.displayHeaderFooter,
      headerTemplate: hf.headerTemplate,
      footerTemplate: hf.footerTemplate,
      margins: {
        top: hf.topMargin,
        bottom: hf.bottomMargin,
        left: margin,
        right: margin
      }
    });
  } finally {
    win.destroy();
  }
}
