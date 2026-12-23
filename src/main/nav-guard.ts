import { BrowserWindow, shell } from 'electron';

/**
 * 外部链接安全校验：仅允许 http: / https: 协议，拒绝内嵌凭据与危险形态。
 * 供主窗口 setWindowOpenHandler 与单测复用，零网络请求。
 */
export function resolveSafeExternalUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  return url.toString();
}

/** 判断是否为应用自身允许加载的本地页面或 Vite 开发服务器地址 */
function isInternalNavigation(targetUrl: string, isDev: boolean): boolean {
  if (isDev) {
    try {
      const parsed = new URL(targetUrl);
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
        && parsed.hostname === 'localhost' && parsed.port === '5173';
    } catch {
      return false;
    }
  }
  return targetUrl.startsWith('file://');
}

/** 为主窗口 webContents 注册导航与新窗口拦截，合法外链经协议校验后交由系统浏览器 */
export function installWindowNavGuards(win: BrowserWindow, isDev: boolean): void {
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (isInternalNavigation(targetUrl, isDev)) return;
    event.preventDefault();
    const safeExternal = resolveSafeExternalUrl(targetUrl);
    if (safeExternal) void shell.openExternal(safeExternal);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    const safeUrl = resolveSafeExternalUrl(url);
    if (safeUrl) void shell.openExternal(safeUrl);
    return { action: 'deny' };
  });
}
