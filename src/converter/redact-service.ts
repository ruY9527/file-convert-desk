/**
 * 离线隐私脱敏服务（v2.5 阶段 1）
 * 100% 本地正则扫描，不发起任何网络请求；逐规则 try/catch 与 ReDoS 防护；
 * 替换时按 start 倒序执行，避免前段替换改变后段索引导致错位。
 */

export type RedactRuleKey = 'phone' | 'id-card' | 'email' | 'bank-card' | 'ip' | 'custom';

export interface RedactRuleConfig {
  phone?: boolean;
  'id-card'?: boolean;
  email?: boolean;
  'bank-card'?: boolean;
  ip?: boolean;
  /** 自定义关键词或正则文本（与 customIsRegex 配合） */
  custom?: string;
  /** true 时把 custom 作为正则解析，false 时作为纯文本关键词 */
  customIsRegex?: boolean;
}

export interface RedactMatch {
  id: string;
  rule: RedactRuleKey;
  start: number;
  end: number;
  original: string;
  replacement: string;
  /** 用户在预览中可单独取消某条误命中 */
  ignored?: boolean;
}

/** 单文件扫描上限，避免超大文本造成卡顿 */
export const MAX_SCAN_CHARS = 2_000_000;
/** 单规则命中上限与单次执行预算 */
const MAX_MATCHES_PER_RULE = 5000;
const RULE_TIME_BUDGET_MS = 400;
const MAX_CUSTOM_PATTERN_LENGTH = 200;
const MAX_CUSTOM_MATCH_CHARS = 200_000;

/** 内置规则定义：顺序即优先级，先命中优先（身份证优先于银行卡，避免 18 位身份证被当作卡号） */
const BUILTIN_RULES: { key: Exclude<RedactRuleKey, 'custom'>; pattern: RegExp; mask: (s: string) => string }[] = [
  {
    key: 'phone',
    pattern: /(?<!\d)1[3-9]\d{9}(?!\d)/g,
    mask: s => `${s.slice(0, 3)}****${s.slice(-4)}`
  },
  {
    key: 'id-card',
    pattern: /(?<!\d)[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    mask: s => `${s.slice(0, 4)}${'*'.repeat(Math.max(0, s.length - 8))}${s.slice(-4)}`
  },
  {
    key: 'email',
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    mask: s => {
      const at = s.indexOf('@');
      if (at <= 0) return '*'.repeat(s.length);
      return `${s[0]}***${s.slice(at)}`;
    }
  },
  {
    key: 'bank-card',
    pattern: /(?<!\d)\d{16,19}(?!\d)/g,
    mask: s => `${'*'.repeat(Math.max(0, s.length - 4))}${s.slice(-4)}`
  },
  {
    key: 'ip',
    pattern: /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d{2}|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d{2}|[1-9]?\d)(?![\d.])/g,
    mask: () => '***.***.***.***'
  }
];

/**
 * 简单的 ReDoS 风险特征检测：拒绝嵌套量词、量化的多选分组、大范围重复与反向引用。
 * 无法替代完整自动机分析，但足以拦截常见灾难性回溯写法。
 */
export function isUnsafeRegexPattern(pattern: string): boolean {
  if (pattern.length > MAX_CUSTOM_PATTERN_LENGTH) return true;
  if (/\\[1-9]/.test(pattern)) return true;
  if (/\([^)]*[+*][^)]*\)[+*{]/.test(pattern)) return true;
  if (/\([^)]*\|[^)]*\)[+*{]/.test(pattern)) return true;
  if (/\{\s*\d{3,}\s*(?:,\s*\d*)?\}/.test(pattern)) return true;
  return false;
}

/** 带迭代次数与时间预算的正则匹配循环，避免异常正则长时间阻塞 UI */
function collectRegexMatches(
  text: string,
  regex: RegExp,
  rule: RedactRuleKey,
  mask: (s: string) => string,
  out: RedactMatch[],
  startId: number
): number {
  let id = startId;
  const deadline = Date.now() + RULE_TIME_BUDGET_MS;
  regex.lastIndex = 0;
  let iterations = 0;
  try {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      iterations += 1;
      if (iterations > MAX_MATCHES_PER_RULE || (iterations % 64 === 0 && Date.now() > deadline)) break;
      const start = match.index;
      const original = match[0];
      if (!original) {
        regex.lastIndex = start + 1;
        continue;
      }
      const end = start + original.length;
      out.push({ id: `${rule}-${id++}`, rule, start, end, original, replacement: mask(original) });
      if (end === regex.lastIndex) continue;
    }
  } catch {
    // 单条规则异常绝不影响其它规则
  }
  return id;
}

/** 区间去重：按 start 升序、长匹配优先，丢弃相互重叠的命中项 */
function dedupeOverlaps(matches: RedactMatch[]): RedactMatch[] {
  const sorted = [...matches].sort((a, b) => a.start - b.start || b.end - a.end);
  const result: RedactMatch[] = [];
  let lastEnd = -1;
  for (const match of sorted) {
    if (match.start < lastEnd) continue;
    result.push(match);
    lastEnd = match.end;
  }
  return result;
}

/** 扫描文本中的敏感信息；每条规则独立 try/catch，自定义正则带 ReDoS 防护 */
export function scanSensitiveText(text: string, rules: RedactRuleConfig): RedactMatch[] {
  if (typeof text !== 'string' || !text) return [];
  const scoped = text.length > MAX_SCAN_CHARS ? text.slice(0, MAX_SCAN_CHARS) : text;
  const config = rules || {};
  const matches: RedactMatch[] = [];
  let nextId = 1;

  for (const rule of BUILTIN_RULES) {
    if (config[rule.key] !== true) continue;
    try {
      nextId = collectRegexMatches(scoped, new RegExp(rule.pattern.source, rule.pattern.flags), rule.key, rule.mask, matches, nextId);
    } catch {
      // 单规则异常隔离
    }
  }

  if (config.custom && config.custom.trim()) {
    const raw = config.custom.trim();
    try {
      let customRegex: RegExp | null = null;
      let mask: (s: string) => string;
      if (config.customIsRegex) {
        if (!isUnsafeRegexPattern(raw)) {
          customRegex = new RegExp(raw, 'g');
        }
        mask = s => '*'.repeat(Math.min(s.length, 64));
      } else {
        const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        customRegex = new RegExp(escaped, 'g');
        mask = s => '*'.repeat(Math.min(s.length, 64));
      }
      if (customRegex) {
        const customScope = scoped.length > MAX_CUSTOM_MATCH_CHARS
          ? scoped.slice(0, MAX_CUSTOM_MATCH_CHARS)
          : scoped;
        nextId = collectRegexMatches(customScope, customRegex, 'custom', mask, matches, nextId);
      }
    } catch {
      // 非法正则直接忽略，不阻断内置规则
    }
  }

  return dedupeOverlaps(matches);
}

/**
 * 按 start 倒序替换未忽略的命中项，避免前段替换改变后段索引。
 * 同时校验区间边界与原文一致性，防止过期/伪造的 matches 破坏文本。
 */
export function applyRedactions(text: string, matches: RedactMatch[]): string {
  if (typeof text !== 'string' || !Array.isArray(matches) || matches.length === 0) return text;
  const valid = matches
    .filter(m => m && !m.ignored && typeof m.start === 'number' && typeof m.end === 'number')
    .filter(m => Number.isInteger(m.start) && Number.isInteger(m.end) && m.start >= 0 && m.end <= text.length && m.end > m.start)
    .filter(m => text.slice(m.start, m.end) === m.original)
    .sort((a, b) => b.start - a.start);

  let result = text;
  let lastStart = Number.MAX_SAFE_INTEGER;
  for (const match of valid) {
    // 防御重叠区间：倒序时只接受完全位于已处理区间之前的命中
    if (match.end > lastStart) continue;
    result = result.slice(0, match.start) + match.replacement + result.slice(match.end);
    lastStart = match.start;
  }
  return result;
}

/** 规则中文标签，供 UI 徽章展示 */
export const REDACT_RULE_LABELS: Record<RedactRuleKey, string> = {
  phone: '手机号',
  'id-card': '身份证号',
  email: '邮箱',
  'bank-card': '银行卡号',
  ip: 'IPv4',
  custom: '自定义'
};

/**
 * 将脱敏结果写为新文件，绝不覆盖原文件；默认在同目录生成 `<name>-redacted<ext>`。
 * 若目标已存在则自动追加序号，避免静默覆盖既有脱敏副本。
 */
export function exportRedactedFile(
  inputPath: string,
  matches: RedactMatch[],
  readText: (p: string) => string,
  outputPath?: string
): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  const text = readText(inputPath);
  const redacted = applyRedactions(text, matches);
  const ext = path.extname(inputPath);
  const base = path.basename(inputPath, ext);
  const isSame = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const defaultPath = path.join(path.dirname(inputPath), `${base}-redacted${ext}`);
  let candidate = outputPath && !isSame(outputPath, inputPath) ? outputPath : defaultPath;
  let index = 1;
  while (fs.existsSync(candidate) && !isSame(candidate, outputPath || '')) {
    const dir = path.dirname(candidate);
    const extName = path.extname(candidate);
    candidate = path.join(dir, `${path.basename(candidate, extName)} (${index++})${extName}`);
  }
  fs.mkdirSync(path.dirname(candidate), { recursive: true });
  fs.writeFileSync(candidate, redacted, 'utf-8');
  return candidate;
}
