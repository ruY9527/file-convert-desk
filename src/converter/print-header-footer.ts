/**
 * PDF 页眉/页脚/页码模板构建（v2.2 阶段 3）。
 * 对接 Electron webContents.printToPDF 的 displayHeaderFooter / headerTemplate / footerTemplate；
 * 对用户文本做 HTML 转义防注入，并保证最小上下边距防止与正文重叠。
 */
import { PdfHeaderFooterOptions } from '../types';

const MARGIN_INCHES: Record<string, number> = { narrow: 0.5, normal: 1, wide: 1.5 };
/** 开启页眉页脚时的最小上下边距（英寸），留出模板空间防重叠 */
export const MIN_HEADER_FOOTER_MARGIN = 0.7;

export function escapeHtmlForPrint(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface PrintHeaderFooterTemplates {
  displayHeaderFooter: boolean;
  headerTemplate: string;
  footerTemplate: string;
  topMargin: number;
  bottomMargin: number;
}

/** 将 {title} / {date} 替换为已转义的安全文本 */
function fillUserText(text: string | undefined, title: string, date: string): string {
  const safe = escapeHtmlForPrint(text || '');
  return safe.replace(/\{title\}/g, escapeHtmlForPrint(title)).replace(/\{date\}/g, escapeHtmlForPrint(date));
}

/** 构建打印模板与边距；未启用时返回空模板与原边距 */
export function buildPrintHeaderFooter(
  hf: PdfHeaderFooterOptions | undefined,
  options: { margins?: string; title?: string; date?: Date } = {}
): PrintHeaderFooterTemplates {
  const baseTop = MARGIN_INCHES[options.margins || 'normal'] ?? 1;
  const baseBottom = baseTop;
  if (!hf || !hf.enabled) {
    return { displayHeaderFooter: false, headerTemplate: '', footerTemplate: '', topMargin: baseTop, bottomMargin: baseBottom };
  }

  const title = options.title || '';
  const d = options.date || new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const headerText = fillUserText(hf.headerText, title, date);
  const footerText = fillUserText(hf.footerText, title, date);
  const pageNumbers = hf.showPageNumbers
    ? '<span class="pageNumber"></span> / <span class="totalPages"></span>'
    : '';

  // Chromium 在打印模板中提供 .pageNumber / .totalPages；hideOnFirstPage 通过 CSS @page:first 尽力隐藏
  const hideFirstCss = hf.hideOnFirstPage
    ? '<style>@page :first { visibility: hidden; }</style>'
    : '';
  const commonStyle = '<style>html,body{margin:0;padding:0;} .fcd-hf{width:100%;font-size:9px;color:#666;font-family:-apple-system,BlinkMacSystemFont,\'Microsoft YaHei\',sans-serif;padding:0 0.7in;box-sizing:border-box;display:flex;justify-content:space-between;}</style>';

  const headerTemplate = `<!DOCTYPE html><html><head><meta charset="UTF-8">${commonStyle}${hideFirstCss}</head><body><div class="fcd-hf"><span>${headerText}</span><span></span></div></body></html>`;
  const footerTemplate = `<!DOCTYPE html><html><head><meta charset="UTF-8">${commonStyle}${hideFirstCss}</head><body><div class="fcd-hf"><span>${footerText}</span><span>${pageNumbers}</span></div></body></html>`;

  return {
    displayHeaderFooter: true,
    headerTemplate,
    footerTemplate,
    topMargin: Math.max(baseTop, MIN_HEADER_FOOTER_MARGIN),
    bottomMargin: Math.max(baseBottom, MIN_HEADER_FOOTER_MARGIN)
  };
}
