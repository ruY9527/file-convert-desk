/**
 * 网页 URL 离线保存（v2.8 阶段 2）。
 * 隐私原则：平时零网络请求，仅当用户主动提交 http/https URL 时抓取；
 * 严禁 file:// 等危险协议、阻断 localhost/私有网段、15s 超时与 10MB 体积上限；
 * 遇登录墙/反爬直接友好报错，绝不尝试绕过。
 */
import * as dns from 'dns';
import * as http from 'http';
import * as https from 'https';
import { sanitizeHtml } from '../converter/html-sanitize';

export const URL_TIMEOUT_MS = 15_000;
export const URL_MAX_BYTES = 10 * 1024 * 1024;

export type UrlErrorCode =
  | 'INVALID_URL'
  | 'BLOCKED_PROTOCOL'
  | 'BLOCKED_HOST'
  | 'HTTP_ERROR'
  | 'LOGIN_WALL'
  | 'TOO_LARGE'
  | 'TIMEOUT';

export class UrlFetchError extends Error {
  constructor(readonly code: UrlErrorCode, message: string) {
    super(message);
    this.name = 'UrlFetchError';
  }
}

/** 纯函数：校验仅允许 http/https 协议，返回规范化 URL 字符串 */
export function validateUrlProtocol(raw: string): URL {
  const trimmed = (raw || '').trim();
  if (!trimmed) throw new UrlFetchError('INVALID_URL', '请输入网页链接');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new UrlFetchError('INVALID_URL', '无效的网页链接');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UrlFetchError('BLOCKED_PROTOCOL', '仅允许 http:// 或 https:// 链接');
  }
  return url;
}

/** 纯函数：判断 IPv4 是否为环回/私有/链路本地/保留地址 */
export function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // 组播与保留地址
  return false;
}

/** 纯函数：判断 IPv6 是否为环回/唯一本地/链路本地/映射 IPv4 */
export function isBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower === '::1' || lower === '::' || lower === '::ffff:0:0') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
  if (/^fe[89ab]/.test(lower)) return true; // link-local
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isBlockedIpv4(mapped[1]);
  return false;
}

/** 纯函数：阻断 localhost 与内网主机/域名 */
export function isBlockedHostname(hostname: string): boolean {
  const host = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host.includes(':')) return isBlockedIpv6(host);
  if (isBlockedIpv4(host)) return true;
  return false;
}

/** 登录墙/反爬关键词检测（仅用于友好提示，绝不尝试绕过） */
const LOGIN_WALL_PATTERNS = [
  /<form[^>]*id=["']?login/i,
  /<input[^>]*type=["']?password/i,
  /captcha|recaptcha|verify you are human|checking your browser|access denied|请登录|需要登录|验证码/i
];

/** 纯函数：剔除噪声节点、提取标题与正文，输出规范化离线 HTML */
export function extractArticleHtml(rawHtml: string): { title: string; html: string } {
  const safe = sanitizeHtml(rawHtml);
  const titleMatch = safe.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim().slice(0, 200) : '网页归档';

  // 移除噪声节点（脚本已由 sanitizeHtml 移除，这里处理布局噪声）
  let body = safe
    .replace(/<(script|style|nav|footer|aside|form|iframe|noscript|svg|button)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|nav|footer|aside|form|iframe|noscript|svg|button)\b[^>]*\/?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // 优先 <article> / <main>，否则取 <body> 或整体
  const article = body.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)
    || body.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (article) body = article[1];
  else {
    const bodyMatch = body.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyMatch) body = bodyMatch[1];
  }

  return {
    title,
    html: `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:860px;margin:0 auto;padding:24px;line-height:1.75;color:#222}img{max-width:100%;height:auto}</style>
</head>
<body>
<article>${body.trim()}</article>
</body>
</html>`
  };
}

function isLoginWall(html: string): boolean {
  return LOGIN_WALL_PATTERNS.some(pattern => pattern.test(html));
}

/** 主动抓取公开网页；DNS 解析后二次校验防 DNS rebinding 访问内网 */
export async function fetchWebPage(
  rawUrl: string,
  redirectDepth = 0
): Promise<{ title: string; html: string; finalUrl: string; bytes: number }> {
  if (redirectDepth > 3) throw new UrlFetchError('HTTP_ERROR', '网页重定向次数过多');
  const url = validateUrlProtocol(rawUrl);
  if (isBlockedHostname(url.hostname)) {
    throw new UrlFetchError('BLOCKED_HOST', '出于安全限制，不允许访问本地或内网地址');
  }

  let addresses: dns.LookupAddress[];
  try {
    addresses = await dns.promises.lookup(url.hostname, { all: true });
  } catch {
    throw new UrlFetchError('BLOCKED_HOST', '无法解析该域名，或域名不可访问');
  }
  if (addresses.length === 0 || addresses.some(addr => isBlockedHostname(addr.address))) {
    throw new UrlFetchError('BLOCKED_HOST', '目标域名解析到了内网地址，已阻止访问');
  }

  return await new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, {
      method: 'GET',
      timeout: URL_TIMEOUT_MS,
      headers: {
        'User-Agent': 'FileConvertDesk/2.8 (offline-archiver)',
        'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8'
      }
    }, res => {
      // 禁止重定向到内网/危险协议：手动处理 Location
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        fetchWebPage(nextUrl, redirectDepth + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode === 401 || res.statusCode === 403 || res.statusCode === 429) {
        res.resume();
        reject(new UrlFetchError('LOGIN_WALL', '目标网页要求登录或启用了反爬验证，无法抓取（本应用不会尝试绕过）'));
        return;
      }
      if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new UrlFetchError('HTTP_ERROR', `网页返回 HTTP ${res.statusCode || '未知'}`));
        return;
      }
      const contentType = String(res.headers['content-type'] || '');
      if (contentType && !/text\/html|application\/xhtml\+xml|text\/plain/i.test(contentType)) {
        res.resume();
        reject(new UrlFetchError('HTTP_ERROR', '目标地址不是 HTML 网页，无法保存为文档'));
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      res.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > URL_MAX_BYTES) {
          req.destroy();
          reject(new UrlFetchError('TOO_LARGE', '网页体积超过 10MB 限制'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        const rawHtml = Buffer.concat(chunks).toString('utf-8');
        if (isLoginWall(rawHtml)) {
          reject(new UrlFetchError('LOGIN_WALL', '目标网页要求登录或启用了反爬验证，无法抓取（本应用不会尝试绕过）'));
          return;
        }
        const { title, html } = extractArticleHtml(rawHtml);
        resolve({ title, html, finalUrl: url.toString(), bytes: total });
      });
      res.on('error', () => reject(new UrlFetchError('HTTP_ERROR', '读取网页响应失败')));
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new UrlFetchError('TIMEOUT', '抓取超时（15 秒），请检查网络或稍后重试'));
    });
    req.on('error', error => {
      if (error instanceof UrlFetchError) { reject(error); return; }
      reject(new UrlFetchError('HTTP_ERROR', `抓取网页失败：${error.message}`));
    });
    req.end();
  });
}
