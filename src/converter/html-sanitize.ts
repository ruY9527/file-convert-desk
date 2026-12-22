/**
 * 打印 / 预览前的 HTML 安全清洗：移除可执行标签、内联事件和危险链接协议。
 * 纯字符串实现，Node 与浏览器端均可复用。
 */
const DANGEROUS_TAGS = '(?:script|iframe|object|embed)';
const DANGEROUS_PROTOCOL = /(?:javascript\s*:|vbscript\s*:|data\s*:\s*text\/html)/i;

export function isSafeUrl(url: string): boolean {
  // 去掉控制字符与空白，防止 ja-vascript: 之类的绕过
  const normalized = url.replace(/[\u0000-\u0020]/g, '');
  return !DANGEROUS_PROTOCOL.test(normalized);
}

export function sanitizeHtml(html: string): string {
  return html
    .replace(new RegExp(`<${DANGEROUS_TAGS}\\b[^>]*>[\\s\\S]*?<\\/${DANGEROUS_TAGS}\\s*>`, 'gi'), '')
    .replace(new RegExp(`<${DANGEROUS_TAGS}\\b[^>]*\\/?>`, 'gi'), '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(\s(?:href|src|action|formaction|xlink:href)\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
      (match, prefix: string) => DANGEROUS_PROTOCOL.test(match) ? `${prefix}"#"` : match)
    .replace(/url\(\s*['"]?\s*(?:javascript|vbscript|data\s*:\s*text\/html)\s*:[^)]*\)/gi, 'url(#)');
}
