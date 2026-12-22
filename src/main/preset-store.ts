import * as fs from 'fs';
import * as path from 'path';
import { ConversionOptions, ConversionPreset, FileFormat } from '../types';

export const PRESET_SCHEMA_VERSION = 2;
export const VALID_TARGETS: FileFormat[] = ['pdf', 'docx', 'md', 'html', 'txt', 'xlsx', 'csv', 'epub'];
const VALID_PAGE_SIZES = ['A4', 'Letter', 'Custom'];
const VALID_MARGINS = ['narrow', 'normal', 'wide'];
const VALID_THEMES = ['clean', 'academic', 'dark-code'];
const VALID_ORIENTATIONS = ['portrait', 'landscape'];
const VALID_CONFLICTS = ['auto-number', 'suffix-converted', 'overwrite-confirm'];
const VALID_IMAGE_MODES = ['inline', 'folder'];
const VALID_AI_TASKS = ['fix-ocr', 'structure-md', 'repair-table', 'summarize'];

export const BUILTIN_PRESETS: ConversionPreset[] = [
  {
    id: 'academic-pdf',
    name: '学术打印 PDF',
    description: 'A4 纵向、标准边距、学术论文排版',
    builtin: true,
    targetFormat: 'pdf',
    options: { pageSize: 'A4', pageOrientation: 'portrait', margins: 'normal', pdfTheme: 'academic' },
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z'
  },
  {
    id: 'blog-md',
    name: '公众号 / 博客 Markdown',
    description: '图片导出到独立资源目录，方便发文',
    builtin: true,
    targetFormat: 'md',
    options: { imageExportMode: 'folder', conflictStrategy: 'auto-number' },
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z'
  },
  {
    id: 'archive-txt',
    name: '归档纯文本',
    description: 'UTF-8 纯文本，同名自动加序号',
    builtin: true,
    targetFormat: 'txt',
    options: { conflictStrategy: 'auto-number', imageExportMode: 'inline' },
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z'
  },
  {
    id: 'scan-ocr-docx',
    name: '扫描件 OCR 转 Word',
    description: '预留 OCR 参数（当前版本未内置识别引擎）',
    builtin: true,
    targetFormat: 'docx',
    options: { ocrEnabled: true, ocrLang: 'chi_sim+eng' },
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z'
  }
];

/** 白名单校验并清洗预设选项，忽略非法字段与取值 */
export function validatePresetOptions(raw: unknown): Partial<ConversionOptions> {
  if (!raw || typeof raw !== 'object') return {};
  const src = raw as Record<string, unknown>;
  const out: Partial<ConversionOptions> = {};
  const pick = (key: string, allowed: readonly string[]) =>
    typeof src[key] === 'string' && allowed.includes(src[key] as string) ? src[key] as any : undefined;

  const pageSize = pick('pageSize', VALID_PAGE_SIZES);
  const margins = pick('margins', VALID_MARGINS);
  const pdfTheme = pick('pdfTheme', VALID_THEMES);
  const pageOrientation = pick('pageOrientation', VALID_ORIENTATIONS);
  const conflictStrategy = pick('conflictStrategy', VALID_CONFLICTS);
  const imageExportMode = pick('imageExportMode', VALID_IMAGE_MODES);
  if (pageSize) out.pageSize = pageSize;
  if (margins) out.margins = margins;
  if (pdfTheme) out.pdfTheme = pdfTheme;
  if (pageOrientation) out.pageOrientation = pageOrientation;
  if (conflictStrategy) out.conflictStrategy = conflictStrategy;
  if (imageExportMode) out.imageExportMode = imageExportMode;
  if (typeof src.ocrEnabled === 'boolean') out.ocrEnabled = src.ocrEnabled;
  if (typeof src.ocrLang === 'string') out.ocrLang = src.ocrLang.slice(0, 100);
  if (src.epubMeta && typeof src.epubMeta === 'object') {
    const meta = src.epubMeta as Record<string, unknown>;
    out.epubMeta = {
      title: typeof meta.title === 'string' ? meta.title.slice(0, 200) : undefined,
      author: typeof meta.author === 'string' ? meta.author.slice(0, 200) : undefined,
      language: typeof meta.language === 'string' ? meta.language.slice(0, 35) : undefined
    };
  }
  if (Array.isArray(src.aiTasks)) {
    const tasks = src.aiTasks.filter((t): t is any => typeof t === 'string' && VALID_AI_TASKS.includes(t));
    if (tasks.length > 0) out.aiTasks = Array.from(new Set(tasks));
  }
  return out;
}

/** 严格校验单条预设；返回 null 表示不合法 */
export function validatePreset(raw: unknown): ConversionPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  if (typeof src.name !== 'string' || !src.name.trim()) return null;
  if (typeof src.targetFormat !== 'string' || !VALID_TARGETS.includes(src.targetFormat as FileFormat)) return null;
  const now = new Date().toISOString();
  return {
    id: typeof src.id === 'string' && src.id.trim() ? src.id : `preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: src.name.trim().slice(0, 60),
    description: typeof src.description === 'string' ? src.description.slice(0, 200) : undefined,
    builtin: src.builtin === true,
    targetFormat: src.targetFormat as FileFormat,
    options: validatePresetOptions(src.options),
    createdAt: typeof src.createdAt === 'string' ? src.createdAt : now,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : now
  };
}

export interface PresetImportResult {
  imported: ConversionPreset[];
  invalid: number;
}

/** 解析导入的 JSON，去重 ID 并跳过内置预设与非法条目 */
export function parseImportedPresets(json: string, existingIds: Set<string>): PresetImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { imported: [], invalid: 1 };
  }
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray((parsed as any).presets) ? (parsed as any).presets : null);
  if (!list) return { imported: [], invalid: 1 };

  const imported: ConversionPreset[] = [];
  const used = new Set(existingIds);
  let invalid = 0;
  for (const raw of list) {
    const preset = validatePreset(raw);
    if (!preset || preset.builtin) {
      invalid += 1;
      continue;
    }
    if (used.has(preset.id)) {
      preset.id = `preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    used.add(preset.id);
    imported.push(preset);
  }
  return { imported, invalid };
}

export function getPresetsPath(userDataDir: string): string {
  return path.join(userDataDir, 'presets.json');
}

function loadCustomPresets(userDataDir: string): ConversionPreset[] {
  try {
    const file = getPresetsPath(userDataDir);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const list = Array.isArray(parsed) ? parsed : parsed?.presets;
    if (!Array.isArray(list)) return [];
    return list.map(validatePreset).filter((p): p is ConversionPreset => !!p && !p.builtin);
  } catch (error) {
    console.error('读取转换预设失败:', error);
    return [];
  }
}

function saveCustomPresets(userDataDir: string, presets: ConversionPreset[]): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(getPresetsPath(userDataDir), JSON.stringify({
    schemaVersion: PRESET_SCHEMA_VERSION,
    presets
  }, null, 2), 'utf-8');
}

export function listPresets(userDataDir: string): ConversionPreset[] {
  return [...BUILTIN_PRESETS, ...loadCustomPresets(userDataDir)];
}

export function savePreset(userDataDir: string, data: unknown): ConversionPreset[] {
  const preset = validatePreset({ ...(typeof data === 'object' && data ? data : {}), builtin: false });
  if (!preset) throw new Error('预设名称或目标格式不合法');
  const custom = loadCustomPresets(userDataDir).filter(p => p.id !== preset.id);
  custom.push(preset);
  saveCustomPresets(userDataDir, custom);
  return listPresets(userDataDir);
}

export function renamePreset(userDataDir: string, id: string, name: string): ConversionPreset[] {
  if (BUILTIN_PRESETS.some(p => p.id === id)) throw new Error('内置预设不可修改');
  if (typeof name !== 'string' || !name.trim()) throw new Error('预设名称不能为空');
  const custom = loadCustomPresets(userDataDir).map(p =>
    p.id === id ? { ...p, name: name.trim().slice(0, 60), updatedAt: new Date().toISOString() } : p);
  saveCustomPresets(userDataDir, custom);
  return listPresets(userDataDir);
}

export function deletePreset(userDataDir: string, id: string): ConversionPreset[] {
  if (BUILTIN_PRESETS.some(p => p.id === id)) throw new Error('内置预设不可删除');
  saveCustomPresets(userDataDir, loadCustomPresets(userDataDir).filter(p => p.id !== id));
  return listPresets(userDataDir);
}

export function exportPresets(userDataDir: string): string {
  return JSON.stringify({
    schemaVersion: PRESET_SCHEMA_VERSION,
    presets: loadCustomPresets(userDataDir)
  }, null, 2);
}

export function importPresets(userDataDir: string, json: string): PresetImportResult & { presets: ConversionPreset[] } {
  const existing = loadCustomPresets(userDataDir);
  const result = parseImportedPresets(json, new Set(existing.map(p => p.id)));
  if (result.imported.length > 0) {
    saveCustomPresets(userDataDir, [...existing, ...result.imported]);
  }
  return { ...result, presets: listPresets(userDataDir) };
}
