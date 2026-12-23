/**
 * 批量命名模板引擎（v2.2 阶段 1）。
 * 支持 {name} / {target} / {date} / {datetime} / {index} / {index:03d}，
 * 并对最终文件名做跨平台非法字符清洗。
 */
export interface FilenameTemplateContext {
  /** 原文件名（无扩展名） */
  name: string;
  /** 目标格式后缀（无点） */
  target: string;
  /** 1-based 序号 */
  index: number;
  /** 便于单元测试注入固定时间 */
  date?: Date;
}

export const DEFAULT_FILENAME_TEMPLATE = '{name}';

/** Windows / macOS 通用非法文件名字符与尾部点空格清洗 */
export function sanitizeFilenameComponent(input: string): string {
  return (input || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[. ]+$/g, '')
    .replace(/^\s+/g, '')
    .trim()
    .slice(0, 120);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateParts(date: Date): { date: string; datetime: string } {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mi = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return {
    date: `${yyyy}-${mm}-${dd}`,
    datetime: `${yyyy}${mm}${dd}_${hh}${mi}${ss}`
  };
}

/**
 * 渲染命名模板。未识别的占位符原样保留（便于用户发现拼写错误），
 * 不合法语法（如 {index:abc}）按普通文本处理，最终统一做清洗。
 */
export function renderFilenameTemplate(
  template: string,
  context: FilenameTemplateContext
): string {
  const { date, datetime } = formatDateParts(context.date instanceof Date ? context.date : new Date());
  const safeIndex = Number.isFinite(context.index) ? Math.max(1, Math.floor(context.index)) : 1;

  const rendered = (template || DEFAULT_FILENAME_TEMPLATE).replace(
    /\{([^{}]+)\}/g,
    (whole, token: string) => {
      const key = token.trim();
      if (key === 'name') return context.name || '';
      if (key === 'target') return context.target || '';
      if (key === 'date') return date;
      if (key === 'datetime') return datetime;
      if (key === 'index') return String(safeIndex);
      const indexMatch = key.match(/^index:0?(\d+)d$/);
      if (indexMatch) {
        const width = Math.min(12, Math.max(1, Number(indexMatch[1])));
        return String(safeIndex).padStart(width, '0');
      }
      return whole;
    }
  );

  return sanitizeFilenameComponent(rendered) || 'converted';
}

/** 返回模板中未识别的占位符，供 UI 给出友好提示 */
export function findUnknownTemplateTokens(template: string): string[] {
  const known = new Set(['name', 'target', 'date', 'datetime', 'index']);
  const unknown: string[] = [];
  for (const match of (template || '').matchAll(/\{([^{}]+)\}/g)) {
    const token = match[1].trim();
    if (known.has(token) || /^index:0?\d+d$/.test(token)) continue;
    unknown.push(match[0]);
  }
  return Array.from(new Set(unknown));
}
