import * as fs from 'fs';
import { TextDecoder } from 'util';

const chardet = require('chardet') as { detect(buffer: Buffer): string | null };
const iconv = require('iconv-lite') as {
  decode(buffer: Buffer, encoding: string): string;
  encodingExists(encoding: string): boolean;
};

/**
 * 按实际编码读取文本文件：优先识别 BOM 与合法 UTF-8，其余情况用 chardet 检测后
 * 交给 iconv-lite 解码（覆盖 GBK / GB18030 / Big5 等 Windows 常见编码）。
 */
export function readTextWithEncoding(filePath: string): string {
  const buffer = fs.readFileSync(filePath);

  if (buffer.length >= 2 && buffer[0] === 0xFF && buffer[1] === 0xFE) {
    return stripBom(iconv.decode(buffer, 'utf-16le'));
  }
  if (buffer.length >= 2 && buffer[0] === 0xFE && buffer[1] === 0xFF) {
    return stripBom(iconv.decode(buffer, 'utf-16be'));
  }
  if (buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) {
    return stripBom(buffer.toString('utf-8'));
  }

  // 合法 UTF-8 直接解码：避免 chardet 将中文 UTF-8 误判为单字节编码
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    if (!decoded.includes('\0')) return decoded;
  } catch {
    // 非 UTF-8，继续自动检测
  }

  const detected = (chardet.detect(buffer) || '').toLowerCase().replace(/[-_]/g, '');
  const candidates: string[] = [];
  const addCandidate = (encoding: string) => {
    if (iconv.encodingExists(encoding) && !candidates.includes(encoding)) candidates.push(encoding);
  };

  if (/^gb(2312|k|18030)$/.test(detected)) addCandidate('gb18030');
  else if (detected === 'utf16le') addCandidate('utf-16le');
  else if (detected === 'utf16be') addCandidate('utf-16be');
  else if (detected === 'big5') addCandidate('big5');
  else if (detected === 'shiftjis' || detected === 'sjis') addCandidate('shift_jis');
  else if (detected === 'euckr') addCandidate('euc-kr');
  else if (detected === 'eucjp') addCandidate('euc-jp');

  // chardet 对含生僻字的 GB18030 文本可能误判为 EUC-JP，加入中文候选并择优
  if (detected !== 'utf16le' && detected !== 'utf16be') {
    addCandidate('gb18030');
    if (detected !== 'big5') addCandidate('big5');
  }
  addCandidate('utf-8');

  let bestText = '';
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const encoding of candidates) {
    const text = iconv.decode(buffer, encoding);
    const score = scoreDecodedText(text, encoding);
    if (score > bestScore) {
      bestScore = score;
      bestText = text;
    }
  }
  return stripBom(bestText);
}

/** 按 CJK/ASCII 字符占比、替换字符与日文假名惩罚给候选解码结果打分 */
function scoreDecodedText(text: string, encoding: string): number {
  let score = 0;
  let kana = 0;
  for (const char of text) {
    const code = char.codePointAt(0) || 0;
    if (code === 0xFFFD || (code < 0x20 && code !== 9 && code !== 10 && code !== 13)) {
      score -= 20;
    } else if (code >= 0x3040 && code <= 0x30FF) {
      kana += 1;
    } else if ((code >= 0x4E00 && code <= 0x9FFF) || (code >= 0x3400 && code <= 0x4DBF)) {
      score += 4;
    } else if (code < 0x80) {
      score += 1;
    }
  }
  // 日文候选保留假名加分，避免把 EUC-JP 文本误判为中文
  if (encoding === 'euc-jp' || encoding === 'shift_jis') score += kana * 2;
  else score -= kana;
  return score;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
}
