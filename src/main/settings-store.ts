import * as fs from 'fs';
import * as path from 'path';
import {
  AppSettings,
  ConflictStrategy,
  DEFAULT_SETTINGS,
  FileFormat,
  OutputMode,
  PdfTheme
} from '../types';

const OUTPUT_MODES: OutputMode[] = ['same-dir', 'downloads', 'desktop', 'custom'];
const CONFLICT_STRATEGIES: ConflictStrategy[] = ['auto-number', 'suffix-converted', 'overwrite-confirm'];
const PDF_THEMES: PdfTheme[] = ['clean', 'academic', 'dark-code'];
const PAGE_SIZES = ['A4', 'Letter'] as const;
const MARGINS = ['narrow', 'normal', 'wide'] as const;
const FORMATS: FileFormat[] = ['pdf', 'docx', 'md', 'html', 'txt'];

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : fallback;
}

/** 容错归一化：损坏字段一律回退默认值，避免坏 JSON 让应用无法启动 */
export function normalizeSettings(raw: unknown): AppSettings {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppSettings>;
  const bounds = source.windowBounds;
  const validBounds = bounds &&
    [bounds.x, bounds.y, bounds.width, bounds.height].every(n => typeof n === 'number' && Number.isFinite(n))
    ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    : undefined;

  return {
    outputMode: pick(source.outputMode, OUTPUT_MODES, DEFAULT_SETTINGS.outputMode),
    customOutputDir: typeof source.customOutputDir === 'string' ? source.customOutputDir : '',
    conflictStrategy: pick(source.conflictStrategy, CONFLICT_STRATEGIES, DEFAULT_SETTINGS.conflictStrategy),
    pdfTheme: pick(source.pdfTheme, PDF_THEMES, DEFAULT_SETTINGS.pdfTheme),
    pageSize: pick(source.pageSize, PAGE_SIZES, DEFAULT_SETTINGS.pageSize),
    margins: pick(source.margins, MARGINS, DEFAULT_SETTINGS.margins),
    lastTargetFormat: pick(source.lastTargetFormat, FORMATS, DEFAULT_SETTINGS.lastTargetFormat),
    windowBounds: validBounds
  };
}

export function getSettingsPath(userDataDir: string): string {
  return path.join(userDataDir, 'settings.json');
}

export function loadSettings(userDataDir: string): AppSettings {
  try {
    const file = getSettingsPath(userDataDir);
    if (!fs.existsSync(file)) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(fs.readFileSync(file, 'utf-8')));
  } catch (error) {
    console.error('读取偏好设置失败，已使用默认设置:', error);
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(userDataDir: string, patch: Partial<AppSettings>): AppSettings {
  const next = normalizeSettings({ ...loadSettings(userDataDir), ...patch });
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(getSettingsPath(userDataDir), JSON.stringify(next, null, 2), 'utf-8');
  } catch (error) {
    console.error('保存偏好设置失败:', error);
  }
  return next;
}
