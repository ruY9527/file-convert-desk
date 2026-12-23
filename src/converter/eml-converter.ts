/**
 * .eml 邮件离线归档（v2.8 阶段 2）。
 * 纯 JS 解析邮件头 + 清洗后正文 + 附件清单，生成规范化 HTML 接入现有 HTML → PDF/DOCX/MD/TXT 链路。
 * 全程离线，零外部工具依赖。
 */
import * as fs from 'fs';
import * as path from 'path';
import { sanitizeHtml } from './html-sanitize';

export const MAX_EML_BYTES = 25 * 1024 * 1024;

export interface EmlAttachmentInfo {
  filename: string;
  contentType: string;
  size: number;
}

export interface EmlParsed {
  subject: string;
  from: string;
  to: string;
  cc: string;
  date: string;
  /** 清洗后的正文 HTML（不含邮件头卡片） */
  bodyHtml: string;
  /** 带邮件头卡片的规范化完整 HTML */
  html: string;
  attachments: EmlAttachmentInfo[];
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** 清洗附件文件名，防路径穿越与非法字符 */
export function safeAttachmentName(rawName: string): string {
  const base = path.basename((rawName || 'attachment').replace(/\\/g, '/'));
  const cleaned = base.replace(/[\u0000-\u001F<>:"|?*]/g, '_').trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned.slice(0, 120) : 'attachment';
}

/** 纯函数：由邮件头与清洗后正文组装规范化 HTML */
export function buildEmlHtml(
  meta: { subject: string; from: string; to: string; cc: string; date: string },
  bodyHtml: string,
  attachments: EmlAttachmentInfo[]
): string {
  const rows = [
    ['主题', meta.subject],
    ['发件人', meta.from],
    ['收件人', meta.to],
    ['抄送', meta.cc],
    ['日期', meta.date]
  ].filter(([, value]) => !!value);

  const headerCard = rows.map(([label, value]) =>
    `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`
  ).join('\n');

  const attachmentNote = attachments.length > 0
    ? `<div class="eml-attachments"><strong>附件（${attachments.length}）：</strong> ${attachments
        .map(att => `${escapeHtml(att.filename)} (${escapeHtml(att.contentType)}, ${att.size} B)`)
        .join('；')}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(meta.subject || '邮件归档')}</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:860px;margin:0 auto;padding:24px;color:#222;line-height:1.7}
.eml-header{width:100%;border-collapse:collapse;margin-bottom:20px;background:#f7f8fa;border:1px solid #e3e6ea;border-radius:6px}
.eml-header th{width:72px;text-align:left;padding:6px 12px;color:#666;font-weight:500;vertical-align:top}
.eml-header td{padding:6px 12px;word-break:break-word}
.eml-body{word-break:break-word}
.eml-attachments{margin-top:20px;padding:10px 12px;background:#f7f8fa;border-radius:6px;font-size:12px;color:#555}
img{max-width:100%;height:auto}
</style>
</head>
<body>
<table class="eml-header">${headerCard}</table>
<div class="eml-body">${bodyHtml}</div>
${attachmentNote}
</body>
</html>`;
}

function formatAddress(value: unknown): string {
  if (!value) return '';
  const list = Array.isArray(value) ? value : [value];
  const parts: string[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { value?: { name?: string; address?: string }[]; text?: string };
    if (Array.isArray(obj.value)) {
      for (const addr of obj.value) {
        if (addr.name && addr.address) parts.push(`${addr.name} <${addr.address}>`);
        else parts.push(addr.address || addr.name || '');
      }
    } else if (typeof obj.text === 'string') {
      parts.push(obj.text);
    }
  }
  return parts.filter(Boolean).join(', ');
}

/** 离线解析 .eml 文件，返回带头卡片的规范化 HTML 与附件清单 */
export async function parseEmlFile(filePath: string): Promise<EmlParsed> {
  const buffer = fs.readFileSync(filePath);
  if (buffer.length > MAX_EML_BYTES) {
    throw new Error(`邮件文件超过 ${MAX_EML_BYTES / 1024 / 1024}MB 限制`);
  }
  const { simpleParser } = await import('mailparser');
  const mail = await simpleParser(buffer);

  const meta = {
    subject: mail.subject || '',
    from: formatAddress(mail.from),
    to: formatAddress(mail.to),
    cc: formatAddress(mail.cc),
    date: mail.date instanceof Date && !Number.isNaN(mail.date.getTime())
      ? mail.date.toLocaleString('zh-CN')
      : ''
  };

  const rawBody = typeof mail.html === 'string' && mail.html.trim()
    ? mail.html
    : `<p>${escapeHtml(mail.text || '').replace(/\n/g, '<br>')}</p>`;
  // 严格清洗脚本/内联事件/危险协议，保留 cid: 内联图片（simpleParser 已转为 data:）
  const bodyHtml = sanitizeHtml(rawBody);

  const attachments: EmlAttachmentInfo[] = (mail.attachments || []).map(att => ({
    filename: safeAttachmentName(att.filename || 'attachment'),
    contentType: att.contentType || 'application/octet-stream',
    size: att.content?.length || 0
  }));

  return {
    ...meta,
    bodyHtml,
    html: buildEmlHtml(meta, bodyHtml, attachments),
    attachments
  };
}

/** 可选：安全导出附件到同名 *_attachments/ 目录，返回实际写出的路径 */
export async function exportEmlAttachments(filePath: string, outputDir: string): Promise<string[]> {
  const buffer = fs.readFileSync(filePath);
  if (buffer.length > MAX_EML_BYTES) throw new Error('邮件文件过大');
  const { simpleParser } = await import('mailparser');
  const mail = await simpleParser(buffer);
  const root = path.resolve(outputDir);
  fs.mkdirSync(root, { recursive: true });
  const used = new Set<string>();
  const written: string[] = [];

  for (const att of mail.attachments || []) {
    const name = safeAttachmentName(att.filename || 'attachment');
    let finalName = name;
    let suffix = 1;
    while (used.has(finalName.toLowerCase())) {
      const ext = path.extname(name);
      finalName = `${path.basename(name, ext)}_${suffix}${ext}`;
      suffix += 1;
    }
    used.add(finalName.toLowerCase());
    const abs = path.resolve(root, finalName);
    if (!abs.startsWith(root + path.sep)) continue;
    fs.writeFileSync(abs, att.content || Buffer.alloc(0));
    written.push(abs);
  }
  return written;
}
