/**
 * v3.4 阶段 1：剪贴板即贴即转（严格零后台轮询）。
 * - 仅在用户主动按 Ctrl/Cmd+V（焦点不在可编辑区）或点击按钮/命令面板时调用；
 * - 优先截图 PNG，其次按严格结构特征嗅探文本格式（JSON/XML/HTML/CSV/TSV/MD/YAML/TXT）；
 * - 临时文件写入 os.tmpdir()/fcd-clipboard-<pid>/，退出时由 before-quit 彻底清理。
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export const CLIPBOARD_TEMP_PREFIX = 'fcd-clipboard-';
export const MAX_CLIPBOARD_BYTES = 20 * 1024 * 1024;

export interface ClipboardPasteResult {
  filePath: string;
  name: string;
  ext: string;
  source: 'image' | 'text';
  size: number;
}

export function getClipboardTempDir(pid: number = process.pid): string {
  return path.join(os.tmpdir(), `${CLIPBOARD_TEMP_PREFIX}${pid}`);
}

/** 安全清理本服务创建的剪贴板临时目录（仅允许 os.tmpdir 下 fcd-clipboard-* 目录） */
export function cleanupClipboardTempDir(dir: string = getClipboardTempDir()): void {
  if (!dir || typeof dir !== 'string') return;
  const resolved = path.resolve(dir);
  const parent = path.resolve(path.dirname(resolved));
  if (parent !== path.resolve(os.tmpdir())) return;
  if (!path.basename(resolved).startsWith(CLIPBOARD_TEMP_PREFIX)) return;
  try {
    fs.rmSync(resolved, { recursive: true, force: true });
  } catch (error) {
    console.error('清理剪贴板临时目录失败:', error);
  }
}

/** 生成带秒级时间戳的剪贴板文件基名；同秒重复时自动追加序号避免覆盖 */
export function uniqueClipboardFileName(ext: string, now: Date = new Date(), dir: string = getClipboardTempDir()): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const base = `clipboard-${stamp}`;
  fs.mkdirSync(dir, { recursive: true });
  let name = `${base}.${ext}`;
  let index = 2;
  while (fs.existsSync(path.join(dir, name))) {
    name = `${base}-${index}.${ext}`;
    index += 1;
  }
  return name;
}

function isConsistentDelimitedTable(lines: string[], delimiter: string): boolean {
  if (lines.length < 2) return false;
  const counts = lines.map(line => line.split(delimiter).length);
  const first = counts[0];
  return first >= 2 && counts.every(count => count === first);
}

/** 纯函数：根据剪贴板文本/HTML 内容嗅探目标扩展名（严格命中才返回结构格式，否则兜底 txt） */
export function sniffClipboardFormat(text: string, html?: string): string {
  const trimmed = (text || '').trim();
  if (!trimmed) return 'txt';

  // JSON：对象或数组
  if (/^[{[]/.test(trimmed)) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') return 'json';
    } catch { /* 继续嗅探 */ }
  }

  // XML：声明或成对根标签
  if (/^<\?xml\b/i.test(trimmed)
    || /^<[A-Za-z_][\w:.-]*(\s[^>]*)?>[\s\S]*<\/[A-Za-z_][\w:.-]*>\s*$/.test(trimmed)) {
    return 'xml';
  }

  // HTML：富文本剪贴板或明显标签结构
  if (/<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<table[\s>]|<div[\s>]|<p[\s>]|<ul[\s>]|<ol[\s>]|<h[1-6][\s>]/i.test(html || '')
    || /<!doctype\s+html|<html[\s>]|<body[\s>]|<table[\s>]|<div[\s>]|<p[\s>]/i.test(trimmed)) {
    return 'html';
  }

  const lines = trimmed.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length >= 2) {
    // TSV 先于 CSV，避免带逗号的制表符表格误判
    if (isConsistentDelimitedTable(lines, '\t')) return 'tsv';
    if (isConsistentDelimitedTable(lines, ',')) return 'csv';
  }

  // Markdown：标题 / 代码块 / 表格 / 列表 / 引用 / 链接
  if (/^#{1,6}\s+\S/m.test(trimmed)
    || /^```[\w-]*\s*$/m.test(trimmed)
    || (/^\|.*\|\s*$/m.test(trimmed) && /^\|[\s:|-]+\|\s*$/m.test(trimmed))
    || /^[-*+]\s+\S/m.test(trimmed)
    || /^\d+\.\s+\S/m.test(trimmed)
    || /^>\s+\S/m.test(trimmed)
    || /\[[^\]]+\]\([^)]+\)/.test(trimmed)) {
    return 'md';
  }

  // YAML：多行 key: value 且能解析为对象
  const yamlLikeLines = lines.filter(line => /^[A-Za-z_][\w.-]*\s*:\s*(.+)?$/.test(line));
  if (yamlLikeLines.length >= 2 && yamlLikeLines.length >= Math.ceil(lines.length * 0.6)) {
    try {
      // 动态导入现有 yaml 依赖，零新增包
      const YAML = (awaitImportYaml());
      const parsed = YAML.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return 'yaml';
    } catch { /* 继续兜底 */ }
  }

  return 'txt';
}

// 同步 require 包装（函数内延迟加载，避免影响冷启动）
function awaitImportYaml(): { parse: (text: string) => unknown } {
  return require('yaml') as { parse: (text: string) => unknown };
}

export interface ClipboardReader {
  readImage(): { isEmpty(): boolean; toPNG(): Buffer };
  readText(): string;
  readHTML(): string;
}

/** 由 electron.clipboard 构造的只读适配器 */
export function electronClipboardReader(): ClipboardReader {
  const { clipboard } = require('electron') as typeof import('electron');
  return {
    readImage: () => clipboard.readImage(),
    readText: () => clipboard.readText(),
    readHTML: () => clipboard.readHTML()
  };
}

/**
 * 主动读取一次剪贴板并落盘到受控临时目录；没有任何内容时返回 null。
 * 绝不注册任何监听或定时器。
 */
export async function captureClipboard(
  reader: ClipboardReader = electronClipboardReader(),
  options: { tempDir?: string; now?: Date } = {}
): Promise<ClipboardPasteResult | null> {
  const tempDir = options.tempDir || getClipboardTempDir();
  const image = reader.readImage();
  if (image && !image.isEmpty()) {
    const buffer = image.toPNG();
    if (buffer.length > MAX_CLIPBOARD_BYTES) throw new Error('剪贴板截图超过 20MB 安全上限');
    const name = uniqueClipboardFileName('png', options.now, tempDir);
    const filePath = path.join(tempDir, name);
    fs.writeFileSync(filePath, buffer);
    return { filePath, name, ext: 'png', source: 'image', size: buffer.length };
  }

  const html = typeof reader.readHTML === 'function' ? reader.readHTML() : '';
  const text = reader.readText();
  const content = text || html;
  if (!content || !content.trim()) return null;
  const buffer = Buffer.from(content, 'utf-8');
  if (buffer.length > MAX_CLIPBOARD_BYTES) throw new Error('剪贴板文本超过 20MB 安全上限');
  const ext = sniffClipboardFormat(text, html);
  const name = uniqueClipboardFileName(ext, options.now, tempDir);
  const filePath = path.join(tempDir, name);
  fs.writeFileSync(filePath, buffer);
  return { filePath, name, ext, source: 'text', size: buffer.length };
}
