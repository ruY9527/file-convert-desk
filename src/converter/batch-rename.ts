/**
 * v3.7 阶段 2：离线安全批量重命名。
 * 安全与能力边界：
 * - 规则按顺序应用：查找/替换（可选正则，复用 ReDoS 长度与嵌套量词守卫）→ 前缀/后缀 →
 *   大小写转换（upper/lower/title）→ 占位符（{index} / {index:03d} / {date}）；
 * - 所有变更必须先经 previewBatchRename（Dry-Run）展示「原名 → 新名」，检测非法字符、空文件名、
 *   路径穿越（sanitizeFileName + assertInsideDir）、批内重名与目标已存在冲突；
 * - 执行阶段采用两阶段临时名中转（原名 → .fcd-rename-tmp-<uuid> → 新名），彻底避免 A↔B 互换覆盖；
 * - 记录成功后映射表，支持 undoBatchRename 一键撤销（仅当目标仍存在且原名未被占用时恢复，
 *   撤销同样使用两阶段中转，支持互换场景回滚）。
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { assertInsideDir, sanitizeFileName } from './mail-merge';
import { assertSafeRegex } from './doc-search';

/** 两阶段重命名临时文件前缀（留在同目录，确保 rename 原子性） */
export const RENAME_TMP_PREFIX = '.fcd-rename-tmp-';
/** 新文件名（不含扩展名）最大长度（与 sanitizeFileName 截断上限一致） */
export const MAX_RENAME_BASE_LENGTH = 100;

export type RenameCaseMode = 'none' | 'upper' | 'lower' | 'title';

export interface BatchRenameRule {
  /** 查找文本；useRegex 时为正则表达式 */
  find?: string;
  /** 替换为（普通模式按字面量，正则模式支持 $1 等捕获引用） */
  replace?: string;
  useRegex?: boolean;
  /** 默认 false（不区分大小写） */
  caseSensitive?: boolean;
  prefix?: string;
  suffix?: string;
  caseMode?: RenameCaseMode;
  /** {index} 起始序号，默认 1 */
  indexStart?: number;
  /** {index} 步长，默认 1 */
  indexStep?: number;
  /** {date} 日期来源：today（默认，当天）或 mtime（文件修改时间） */
  dateSource?: 'today' | 'mtime';
}

export interface BatchRenameOptions {
  /** 待重命名文件的绝对路径列表（顺序决定 {index} 序号） */
  files: string[];
  rule: BatchRenameRule;
  /** 可注入的「今天」日期（YYYY-MM-DD），便于测试与可复现 Dry-Run */
  today?: string;
}

export interface BatchRenamePreviewItem {
  /** 输入顺序（1-based） */
  index: number;
  originalPath: string;
  originalName: string;
  newPath: string;
  newName: string;
  changed: boolean;
  status: 'ready' | 'unchanged' | 'error';
  error?: string;
  /** 该文件在规则中占位符 {index} 的取值 */
  placeholderIndex: number;
}

export interface BatchRenamePreview {
  items: BatchRenamePreviewItem[];
  totalCount: number;
  readyCount: number;
  unchangedCount: number;
  errorCount: number;
  hasConflicts: boolean;
  conflicts: string[];
  canApply: boolean;
}

export interface BatchRenameRecord {
  from: string;
  to: string;
}

export interface BatchRenameFailure {
  path: string;
  error: string;
}

export interface BatchRenameExecutionResult {
  ok: boolean;
  preview: BatchRenamePreview;
  records: BatchRenameRecord[];
  /** 未改动（unchanged）而跳过的文件路径 */
  skipped: string[];
  failed: BatchRenameFailure[];
  errors: string[];
}

export interface BatchRenameUndoResult {
  ok: boolean;
  /** 已成功恢复的映射：from 为当前（新）路径，to 为恢复后的原路径 */
  restored: BatchRenameRecord[];
  skipped: Array<{ path: string; reason: string }>;
  failed: BatchRenameFailure[];
  /** 未恢复的原始映射（可用于下次继续撤销或持久化） */
  remaining: BatchRenameRecord[];
}

export interface BatchRenameStoreData {
  version: 1;
  updatedAt: string;
  records: BatchRenameRecord[];
}

const INDEX_TOKEN_RE = /\{index(?::0?(\d+)d)?\}/gi;
const MAX_INDEX_PADDING = 12;

function normalizePathKey(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function normalizeInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.trunc(value);
}

/** 格式化日期为 YYYY-MM-DD（供 {date} 占位符使用） */
export function formatRenameDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function validateRenameRule(rule: BatchRenameRule): void {
  if (!rule || typeof rule !== 'object') throw new UserFacingError('缺少重命名规则');
  const mode = rule.caseMode ?? 'none';
  if (mode !== 'none' && mode !== 'upper' && mode !== 'lower' && mode !== 'title') {
    throw new UserFacingError('大小写转换仅支持 none / upper / lower / title');
  }
  if (rule.dateSource !== undefined && rule.dateSource !== 'today' && rule.dateSource !== 'mtime') {
    throw new UserFacingError('日期来源仅支持 today 或 mtime');
  }
  if (typeof rule.find === 'string' && rule.find.length > 0 && rule.useRegex) {
    assertSafeRegex(rule.find);
    try {
      // eslint-disable-next-line no-new
      new RegExp(rule.find, `g${rule.caseSensitive ? '' : 'i'}`);
    } catch (error) {
      throw new UserFacingError(
        `正则表达式语法错误：${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
}

/** 展开重命名占位符：{index}、{index:03d}、{date}（大小写不敏感） */
export function expandRenamePlaceholders(
  template: string,
  context: { index: number; date: string }
): string {
  const withIndex = template.replace(INDEX_TOKEN_RE, (_match, pad?: string) => {
    const width = pad ? Math.min(parseInt(pad, 10) || 0, MAX_INDEX_PADDING) : 0;
    const num = String(context.index);
    return width > 0 ? num.padStart(width, '0') : num;
  });
  return withIndex.replace(/\{date\}/gi, context.date);
}

function toTitleCase(text: string): string {
  return text.replace(/[A-Za-z]+/g, word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}

/** 纯函数：按「查找替换 → 前后缀 → 大小写 → 占位符」顺序对主名（不含扩展名）应用规则 */
export function applyRenameRule(
  baseName: string,
  rule: BatchRenameRule,
  context: { index: number; date: string }
): string {
  let name = baseName;

  // 1. 查找 / 替换
  if (typeof rule.find === 'string' && rule.find.length > 0) {
    const replacement = typeof rule.replace === 'string' ? rule.replace : '';
    if (rule.useRegex) {
      const regex = new RegExp(rule.find, `g${rule.caseSensitive ? '' : 'i'}`);
      name = name.replace(regex, replacement);
    } else if (rule.caseSensitive) {
      name = name.split(rule.find).join(replacement);
    } else {
      const escaped = rule.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      name = name.replace(new RegExp(escaped, 'gi'), () => replacement);
    }
  }

  // 2. 前缀 / 后缀
  const prefix = typeof rule.prefix === 'string' ? rule.prefix : '';
  const suffix = typeof rule.suffix === 'string' ? rule.suffix : '';
  name = `${prefix}${name}${suffix}`;

  // 3. 大小写转换
  const mode = rule.caseMode ?? 'none';
  if (mode === 'upper') name = name.toUpperCase();
  else if (mode === 'lower') name = name.toLowerCase();
  else if (mode === 'title') name = toTitleCase(name);

  // 4. 占位符（{index} / {index:03d} / {date}）
  return expandRenamePlaceholders(name, context);
}

/**
 * 校验新主名（不含扩展名）。返回错误信息，合法时返回 null。
 * 不静默修正非法名称，便于用户在 Dry-Run 阶段发现并调整规则。
 */
export function validateNewBaseName(rawBase: string): string | null {
  if (typeof rawBase !== 'string' || rawBase.trim().length === 0) return '新文件名为空';
  if (/[\\/:*?"<>|\x00-\x1f\x7f]/.test(rawBase)) return `新文件名包含非法字符：${rawBase}`;
  if (/[\s.]$/.test(rawBase)) return `新文件名不能以空格或点结尾：${rawBase}`;
  if (rawBase.length > MAX_RENAME_BASE_LENGTH) {
    return `新文件名过长（最多 ${MAX_RENAME_BASE_LENGTH} 字符）`;
  }
  const cleaned = sanitizeFileName(rawBase);
  if (cleaned !== rawBase) return `新文件名包含不可用片段（如连续的点或首尾符号）：${rawBase}`;
  return null;
}

function splitFileName(fileName: string): { base: string; ext: string } {
  const ext = path.extname(fileName);
  return { base: fileName.slice(0, fileName.length - ext.length), ext };
}

/**
 * Dry-Run：根据规则计算每个文件的新名称并检测全部冲突（非法字符、空名、路径穿越、批内重名、目标已存在）。
 * 不修改任何文件。
 */
export function previewBatchRename(options: BatchRenameOptions): BatchRenamePreview {
  if (!options || typeof options !== 'object') throw new UserFacingError('缺少批量重命名参数');
  const rule = options.rule ?? {};
  validateRenameRule(rule);
  const rawFiles = Array.isArray(options.files)
    ? options.files.filter(f => typeof f === 'string' && f.trim().length > 0)
    : [];
  if (rawFiles.length === 0) throw new UserFacingError('请至少选择一个需要重命名的文件');

  const today = typeof options.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(options.today)
    ? options.today
    : formatRenameDate(new Date());
  const indexStart = normalizeInt(rule.indexStart, 1);
  const indexStep = normalizeInt(rule.indexStep, 1);

  // 输入去重（保持输入顺序，决定序号）
  const uniqueInputs: string[] = [];
  const seenInputs = new Set<string>();
  for (const file of rawFiles) {
    const resolved = path.resolve(file);
    const key = normalizePathKey(resolved);
    if (seenInputs.has(key)) continue;
    seenInputs.add(key);
    uniqueInputs.push(resolved);
  }

  const items: BatchRenamePreviewItem[] = uniqueInputs.map((originalPath, i) => {
    const originalName = path.basename(originalPath);
    const dir = path.dirname(originalPath);
    const { base, ext } = splitFileName(originalName);
    const placeholderIndex = indexStart + i * indexStep;

    let stat: fs.Stats | null = null;
    let statError: string | null = null;
    try {
      stat = fs.statSync(originalPath);
      if (!stat.isFile()) statError = '不是文件，无法重命名';
    } catch {
      statError = '文件不存在或无法访问';
    }

    const date = rule.dateSource === 'mtime' && stat
      ? formatRenameDate(new Date(stat.mtimeMs))
      : today;
    const rawBase = applyRenameRule(base, rule, { index: placeholderIndex, date });
    const nameError = statError ?? validateNewBaseName(rawBase);

    if (nameError) {
      return {
        index: i + 1,
        originalPath,
        originalName,
        newPath: originalPath,
        newName: originalName,
        changed: false,
        status: 'error' as const,
        error: nameError,
        placeholderIndex
      };
    }

    const newName = `${rawBase}${ext}`;
    let newPath: string;
    try {
      newPath = assertInsideDir(dir, path.join(dir, newName));
    } catch (error) {
      return {
        index: i + 1,
        originalPath,
        originalName,
        newPath: originalPath,
        newName: originalName,
        changed: false,
        status: 'error' as const,
        error: error instanceof Error ? error.message : String(error),
        placeholderIndex
      };
    }
    const changed = newPath !== originalPath;
    return {
      index: i + 1,
      originalPath,
      originalName,
      newPath,
      newName,
      changed,
      status: changed ? 'ready' : 'unchanged',
      placeholderIndex
    };
  });

  // 批内目标重名检测（大小写不敏感归一，循环至稳定以处理连锁冲突）
  let changedFlag = true;
  while (changedFlag) {
    changedFlag = false;
    const byTarget = new Map<string, BatchRenamePreviewItem[]>();
    for (const item of items) {
      if (item.status !== 'ready') continue;
      const key = normalizePathKey(item.newPath);
      const group = byTarget.get(key);
      if (group) group.push(item);
      else byTarget.set(key, [item]);
    }
    for (const group of byTarget.values()) {
      if (group.length < 2) continue;
      for (const item of group) {
        item.status = 'error';
        item.error = '与本批次其他文件的目标名称重复';
        changedFlag = true;
      }
    }
  }

  // 目标已存在检测：仅当目标位置被「不会移走的文件」占用时才算冲突
  const sourceByKey = new Map<string, BatchRenamePreviewItem>();
  for (const item of items) {
    const key = normalizePathKey(item.originalPath);
    if (!sourceByKey.has(key)) sourceByKey.set(key, item);
  }
  for (let pass = 0; pass <= items.length; pass += 1) {
    let changedThisPass = false;
    for (const item of items) {
      if (item.status !== 'ready') continue;
      const targetKey = normalizePathKey(item.newPath);
      const sourceKey = normalizePathKey(item.originalPath);
      // 仅大小写变化的改名：两阶段中转可安全处理，不算「目标已存在」
      if (targetKey === sourceKey) continue;
      if (!fs.existsSync(item.newPath)) continue;
      const owner = sourceByKey.get(targetKey);
      if (owner) {
        // 批次内占用该目标的源文件也会被移走时允许（A↔B 互换、链式改名）
        if (owner.status === 'ready') continue;
        item.status = 'error';
        item.error = owner.status === 'unchanged'
          ? '目标名称与批次中未改名的文件重名'
          : '目标名称被批次中存在错误的文件占用';
        changedThisPass = true;
        continue;
      }
      item.status = 'error';
      item.error = '目标文件已存在';
      changedThisPass = true;
    }
    if (!changedThisPass) break;
  }

  const readyCount = items.filter(i => i.status === 'ready').length;
  const unchangedCount = items.filter(i => i.status === 'unchanged').length;
  const errorCount = items.filter(i => i.status === 'error').length;
  const conflicts = items
    .filter(i => i.status === 'error')
    .map(i => `${i.originalName}：${i.error ?? '冲突'}`);

  return {
    items,
    totalCount: items.length,
    readyCount,
    unchangedCount,
    errorCount,
    hasConflicts: errorCount > 0,
    conflicts,
    canApply: readyCount > 0 && errorCount === 0
  };
}

interface StagedRename {
  from: string;
  to: string;
  tmpPath: string;
}

function makeTempPath(dir: string): string {
  const name = `${RENAME_TMP_PREFIX}${crypto.randomUUID()}`;
  return assertInsideDir(dir, path.join(dir, name));
}

export interface TwoPhaseRenamePair {
  from: string;
  to: string;
}

export interface TwoPhaseRenameResult {
  ok: boolean;
  records: BatchRenameRecord[];
  failed: BatchRenameFailure[];
  errors: string[];
}

/**
 * 两阶段改名内核：先把全部源文件移入同目录临时名，再落位到目标名。
 * 彻底避免 A→B 与 B→A 互换时互相覆盖；第一阶段任一失败全部回滚，第二阶段失败单项回滚。
 */
export function performTwoPhaseRename(pairs: TwoPhaseRenamePair[]): TwoPhaseRenameResult {
  const staged: StagedRename[] = [];
  const skippedFailures: BatchRenameFailure[] = [];

  // 阶段一：原名 → 临时名（同目录，保持原子性）
  for (const pair of pairs) {
    if (!pair || typeof pair.from !== 'string' || typeof pair.to !== 'string'
      || !pair.from.trim() || !pair.to.trim()) {
      skippedFailures.push({ path: String(pair?.from ?? ''), error: '重命名参数无效' });
      continue;
    }
    const from = path.resolve(pair.from);
    const to = path.resolve(pair.to);
    if (from === to) continue;
    const dir = path.dirname(from);
    try {
      const tmpPath = makeTempPath(dir);
      fs.renameSync(from, tmpPath);
      staged.push({ from, to, tmpPath });
    } catch (error) {
      // 第一阶段失败：回滚已移动的临时名，保证原状
      for (const prev of staged.reverse()) {
        try { fs.renameSync(prev.tmpPath, prev.from); } catch { /* 回滚失败保留现场 */ }
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        records: [],
        failed: [...skippedFailures, { path: from, error: message }],
        errors: [`重命名失败，已全部回滚：${message}`]
      };
    }
  }

  // 阶段二：临时名 → 新名
  const records: BatchRenameRecord[] = [];
  const failed: BatchRenameFailure[] = [...skippedFailures];
  for (const entry of staged) {
    try {
      fs.renameSync(entry.tmpPath, entry.to);
      records.push({ from: entry.from, to: entry.to });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failed.push({ path: entry.from, error: message });
      try { fs.renameSync(entry.tmpPath, entry.from); } catch { /* 回滚失败：临时文件保留在磁盘上 */ }
    }
  }
  return {
    ok: failed.length === 0,
    records,
    failed,
    errors: failed.map(f => `${path.basename(f.path)}：${f.error}`)
  };
}

/**
 * 执行批量重命名：内部重新 Dry-Run 校验，任何冲突或错误都会取消执行。
 * 两阶段中转：原名 → 临时名（全部成功后）→ 新名；第一阶段失败全部回滚。
 */
export function executeBatchRename(options: BatchRenameOptions): BatchRenameExecutionResult {
  const preview = previewBatchRename(options);
  const errors: string[] = [];
  if (preview.errorCount > 0) errors.push(`存在 ${preview.errorCount} 个冲突或错误项，已取消执行`);
  if (preview.readyCount === 0) errors.push('没有需要重命名的文件');
  const skipped = preview.items.filter(i => i.status === 'unchanged').map(i => i.originalPath);
  if (errors.length > 0) {
    return { ok: false, preview, records: [], skipped, failed: [], errors };
  }

  const ready = preview.items.filter(i => i.status === 'ready');
  const outcome = performTwoPhaseRename(ready.map(item => ({ from: item.originalPath, to: item.newPath })));
  return {
    ok: outcome.ok,
    preview,
    records: outcome.records,
    skipped,
    failed: outcome.failed,
    errors: outcome.errors
  };
}

function fileExists(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * 一键撤销最近一次批量重命名。
 * 仅当「新文件仍存在」且「原路径未被非本批次文件占用」时恢复；撤销同样使用两阶段临时名中转。
 */
export function undoBatchRename(records: BatchRenameRecord[]): BatchRenameUndoResult {
  if (!Array.isArray(records) || records.length === 0) {
    throw new UserFacingError('没有可撤销的重命名记录');
  }
  const normalized: BatchRenameRecord[] = [];
  const seenTo = new Set<string>();
  for (const record of records) {
    if (!record || typeof record.from !== 'string' || typeof record.to !== 'string') continue;
    if (!record.from.trim() || !record.to.trim()) continue;
    const from = path.resolve(record.from);
    const to = path.resolve(record.to);
    const key = normalizePathKey(to);
    if (seenTo.has(key)) continue;
    seenTo.add(key);
    normalized.push({ from, to });
  }
  if (normalized.length === 0) throw new UserFacingError('没有可撤销的重命名记录');

  const skipped: Array<{ path: string; reason: string }> = [];
  const candidates: BatchRenameRecord[] = [];
  const movingTargets = new Set(
    normalized.filter(r => fileExists(r.to)).map(r => normalizePathKey(r.to))
  );

  for (const record of normalized) {
    if (path.dirname(record.from) !== path.dirname(record.to)) {
      skipped.push({ path: record.to, reason: '重命名记录无效（跨目录），已跳过' });
      continue;
    }
    if (!fileExists(record.to)) {
      skipped.push({ path: record.to, reason: '目标文件不存在或已被移动' });
      continue;
    }
    if (fileExists(record.from) && !movingTargets.has(normalizePathKey(record.from))) {
      skipped.push({ path: record.from, reason: '原文件名已被其他文件占用' });
      continue;
    }
    candidates.push(record);
  }

  const staged: StagedRename[] = [];
  const failed: BatchRenameFailure[] = [];
  const restored: BatchRenameRecord[] = [];

  // 阶段一：新名 → 临时名
  for (const record of candidates) {
    const dir = path.dirname(record.to);
    try {
      const tmpPath = makeTempPath(dir);
      fs.renameSync(record.to, tmpPath);
      staged.push({ from: record.to, to: record.from, tmpPath });
    } catch (error) {
      failed.push({ path: record.to, error: error instanceof Error ? error.message : String(error) });
    }
  }
  // 阶段二：临时名 → 原名
  for (const entry of staged) {
    try {
      fs.renameSync(entry.tmpPath, entry.to);
      restored.push({ from: entry.from, to: entry.to });
    } catch (error) {
      failed.push({ path: entry.from, error: error instanceof Error ? error.message : String(error) });
      try { fs.renameSync(entry.tmpPath, entry.from); } catch { /* 回滚失败：临时文件保留在磁盘上 */ }
    }
  }

  const remaining = normalized.filter(r => !restored.some(x => x.from === r.to && x.to === r.from));
  return { ok: failed.length === 0, restored, skipped, failed, remaining };
}

/** 将最近一次成功的重命名映射持久化到 JSON（失败不影响主流程） */
export function saveRenameHistory(storePath: string, records: BatchRenameRecord[]): void {
  try {
    const resolved = path.resolve(storePath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    const data: BatchRenameStoreData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      records: Array.isArray(records) ? records : []
    };
    fs.writeFileSync(resolved, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // 忽略持久化失败
  }
}

/** 读取最近一次重命名映射（文件缺失或损坏时返回空数组） */
export function loadRenameHistory(storePath: string): BatchRenameRecord[] {
  try {
    const raw = fs.readFileSync(storePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<BatchRenameStoreData>;
    if (!parsed || !Array.isArray(parsed.records)) return [];
    return parsed.records.filter(
      (r): r is BatchRenameRecord =>
        !!r && typeof r.from === 'string' && typeof r.to === 'string'
    );
  } catch {
    return [];
  }
}
