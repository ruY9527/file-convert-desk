import * as fs from 'fs';
import * as path from 'path';
import {
  AiConfig,
  AiTask,
  AppSettings,
  ConflictStrategy,
  FolderOutputMode,
  DEFAULT_AI_CONFIG,
  DEFAULT_SETTINGS,
  FileFormat,
  HookConfig,
  ImageExportMode,
  Locale,
  McpConfig,
  DEFAULT_MCP_CONFIG,
  OutputMode,
  PageOrientation,
  PdfHeaderFooterOptions,
  PdfTheme,
  ThemeMode,
  WatchFolderRule,
  ScheduledTaskRule
} from '../types';

export const CURRENT_SCHEMA_VERSION = 2;

const OUTPUT_MODES: OutputMode[] = ['app-datas', 'same-dir', 'downloads', 'desktop', 'custom'];
const CONFLICT_STRATEGIES: ConflictStrategy[] = ['auto-number', 'suffix-converted', 'overwrite-confirm'];
const PDF_THEMES: PdfTheme[] = ['clean', 'academic', 'dark-code'];
const PAGE_SIZES = ['A4', 'Letter'] as const;
const MARGINS = ['narrow', 'normal', 'wide'] as const;
const ORIENTATIONS: PageOrientation[] = ['portrait', 'landscape'];
const IMAGE_MODES: ImageExportMode[] = ['inline', 'folder'];
const LOCALES: Locale[] = ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'];
const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark'];
const AI_TASKS: AiTask[] = ['fix-ocr', 'structure-md', 'repair-table', 'summarize'];
const FOLDER_OUTPUT_MODES: FolderOutputMode[] = ['flat', 'preserve'];
const FORMATS: FileFormat[] = ['pdf', 'docx', 'md', 'html', 'txt'];

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : fallback;
}

function normalizeAiConfig(raw: unknown): AiConfig {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<AiConfig>;
  return {
    enabled: source.enabled === true,
    baseUrl: typeof source.baseUrl === 'string' && source.baseUrl.trim() ? source.baseUrl : DEFAULT_AI_CONFIG.baseUrl,
    model: typeof source.model === 'string' ? source.model : '',
    apiKeyEncrypted: typeof source.apiKeyEncrypted === 'string' ? source.apiKeyEncrypted : undefined,
    tasks: Array.isArray(source.tasks)
      ? Array.from(new Set(source.tasks.filter((task): task is AiTask => AI_TASKS.includes(task))))
      : []
  };
}

function normalizeHeaderFooter(raw: unknown): PdfHeaderFooterOptions {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<PdfHeaderFooterOptions>;
  return {
    enabled: source.enabled === true,
    headerText: typeof source.headerText === 'string' ? source.headerText.slice(0, 300) : undefined,
    footerText: typeof source.footerText === 'string' ? source.footerText.slice(0, 300) : undefined,
    showPageNumbers: source.showPageNumbers === true,
    hideOnFirstPage: source.hideOnFirstPage === true
  };
}

function normalizeHookConfig(raw: unknown): HookConfig {
  const source = raw && typeof raw === 'object' ? raw as Partial<HookConfig> : {};
  return {
    enabled: source.enabled === true && typeof source.scriptPath === 'string' && source.scriptPath.trim().length > 0,
    scriptPath: typeof source.scriptPath === 'string' ? source.scriptPath : ''
  };
}

function normalizeWatchFolders(raw: unknown): WatchFolderRule[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((rule): rule is WatchFolderRule => !!rule && typeof rule === 'object')
    .map(rule => ({
      id: typeof rule.id === 'string' ? rule.id : `wf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      enabled: rule.enabled === true,
      inputDir: typeof rule.inputDir === 'string' ? rule.inputDir : '',
      outputDir: typeof rule.outputDir === 'string' ? rule.outputDir : '',
      presetId: typeof rule.presetId === 'string' ? rule.presetId : '',
      actionType: (rule.actionType === 'workflow' ? 'workflow' : rule.actionType === 'preset' ? 'preset' : undefined) as WatchFolderRule['actionType'],
      workflowId: typeof rule.workflowId === 'string' && rule.workflowId.trim() ? rule.workflowId.trim().slice(0, 80) : undefined,
      moveProcessedTo: typeof rule.moveProcessedTo === 'string' ? rule.moveProcessedTo : undefined
    }))
    .filter(rule => rule.inputDir && rule.outputDir);
}

function normalizeScheduledTasks(raw: unknown): ScheduledTaskRule[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((rule): rule is ScheduledTaskRule => !!rule && typeof rule === 'object')
    .map(rule => {
      const schedule = rule.schedule;
      const normalized: ScheduledTaskRule = {
        id: typeof rule.id === 'string' ? rule.id : `sch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: typeof rule.name === 'string' ? rule.name.slice(0, 80) : '定时任务',
        enabled: rule.enabled === true,
        inputDir: typeof rule.inputDir === 'string' ? rule.inputDir : '',
        outputDir: typeof rule.outputDir === 'string' ? rule.outputDir : '',
        presetId: typeof rule.presetId === 'string' ? rule.presetId : '',
        actionType: (rule.actionType === 'workflow' ? 'workflow' : rule.actionType === 'preset' ? 'preset' : undefined) as WatchFolderRule['actionType'],
        workflowId: typeof rule.workflowId === 'string' && rule.workflowId.trim() ? rule.workflowId.trim().slice(0, 80) : undefined,
        schedule: schedule && schedule.kind === 'daily'
          ? { kind: 'daily', hour: Math.max(0, Math.min(23, Number(schedule.hour) || 0)), minute: Math.max(0, Math.min(59, Number(schedule.minute) || 0)) }
          : { kind: 'interval', hours: Math.max(0.1, Math.min(720, Number((schedule as { hours?: number })?.hours) || 24)) },
        lastRunAt: typeof rule.lastRunAt === 'string' ? rule.lastRunAt : undefined
      };
      return normalized;
    })
    .filter(rule => rule.inputDir && rule.outputDir);
}

function normalizeMcpConfig(raw: unknown): McpConfig {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<McpConfig>;
  const dirs = Array.isArray(source.allowedDirs)
    ? Array.from(new Set(source.allowedDirs.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)))
    : [];
  return {
    enabled: source.enabled === true,
    allowedDirs: dirs.slice(0, 50)
  };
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
    schemaVersion: CURRENT_SCHEMA_VERSION,
    outputMode: pick(source.outputMode, OUTPUT_MODES, DEFAULT_SETTINGS.outputMode),
    customOutputDir: typeof source.customOutputDir === 'string' ? source.customOutputDir : '',
    conflictStrategy: pick(source.conflictStrategy, CONFLICT_STRATEGIES, DEFAULT_SETTINGS.conflictStrategy),
    pdfTheme: pick(source.pdfTheme, PDF_THEMES, DEFAULT_SETTINGS.pdfTheme),
    pageSize: pick(source.pageSize, PAGE_SIZES, DEFAULT_SETTINGS.pageSize),
    defaultOrientation: pick(source.defaultOrientation, ORIENTATIONS, DEFAULT_SETTINGS.defaultOrientation),
    margins: pick(source.margins, MARGINS, DEFAULT_SETTINGS.margins),
    imageExportMode: pick(source.imageExportMode, IMAGE_MODES, DEFAULT_SETTINGS.imageExportMode),
    lastTargetFormat: pick(source.lastTargetFormat, FORMATS, DEFAULT_SETTINGS.lastTargetFormat),
    locale: pick(source.locale, LOCALES, DEFAULT_SETTINGS.locale),
    themeMode: pick(source.themeMode, THEME_MODES, DEFAULT_SETTINGS.themeMode),
    concurrency: ([1, 2, 4] as const).includes(source.concurrency as 1 | 2 | 4)
      ? source.concurrency as 1 | 2 | 4
      : DEFAULT_SETTINGS.concurrency,
    miniWindowShortcut: typeof source.miniWindowShortcut === 'string' && source.miniWindowShortcut.trim()
      ? source.miniWindowShortcut
      : undefined,
    customShortcuts: (() => {
      if (!source.customShortcuts || typeof source.customShortcuts !== 'object' || Array.isArray(source.customShortcuts)) {
        return undefined;
      }
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(source.customShortcuts as Record<string, unknown>).slice(0, 20)) {
        if (typeof v === 'string' && v.trim() && v.trim().length <= 60 && k.trim()) {
          out[k.trim().slice(0, 40)] = v.trim();
        }
      }
      return Object.keys(out).length > 0 ? out : undefined;
    })(),
    pinnedTools: (() => {
      const p = source.pinnedTools;
      if (!p || typeof p !== 'object' || Array.isArray(p)) return undefined;
      const clean = (arr: unknown) => Array.isArray(arr)
        ? Array.from(new Set(arr.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map(x => x.trim()))).slice(0, 30)
        : undefined;
      const pdf = clean((p as { pdf?: unknown }).pdf);
      const docs = clean((p as { docs?: unknown }).docs);
      return (pdf && pdf.length > 0) || (docs && docs.length > 0) ? { ...(pdf ? { pdf } : {}), ...(docs ? { docs } : {}) } : undefined;
    })(),
    contextMenuEnabled: source.contextMenuEnabled === true,
    folderOutputMode: pick(source.folderOutputMode, FOLDER_OUTPUT_MODES, DEFAULT_SETTINGS.folderOutputMode),
    filenameTemplate: typeof source.filenameTemplate === 'string' ? source.filenameTemplate.slice(0, 200) : '',
    pdfHeaderFooter: normalizeHeaderFooter(source.pdfHeaderFooter),
    customCss: typeof source.customCss === 'string' ? source.customCss.slice(0, 20000) : '',
    docxStyle: {
      fontFamily: typeof source.docxStyle?.fontFamily === 'string' ? source.docxStyle.fontFamily.slice(0, 80) : undefined,
      fontSize: typeof source.docxStyle?.fontSize === 'number' ? source.docxStyle.fontSize : undefined,
      lineSpacing: typeof source.docxStyle?.lineSpacing === 'number' ? source.docxStyle.lineSpacing : undefined,
      firstLineIndentChars: typeof source.docxStyle?.firstLineIndentChars === 'number'
        ? source.docxStyle.firstLineIndentChars : 0
    },
    mergeOutputToSinglePdf: source.mergeOutputToSinglePdf === true,
    zipOutputs: source.zipOutputs === true,
    openOutputDirAfterDone: source.openOutputDirAfterDone === true,
    aiConfig: normalizeAiConfig(source.aiConfig),
    watchFolders: normalizeWatchFolders(source.watchFolders),
    scheduledTasks: normalizeScheduledTasks(source.scheduledTasks),
    homeQuickPanelCollapsed: source.homeQuickPanelCollapsed === true,
    sidebarCollapsed: source.sidebarCollapsed === true,
    lastSeenVersion: typeof source.lastSeenVersion === 'string' ? source.lastSeenVersion.slice(0, 40) : undefined,
    postProcessHook: normalizeHookConfig(source.postProcessHook),
    onboardingCompleted: source.onboardingCompleted === true,
    warnDuplicateCompleted: source.warnDuplicateCompleted !== false,
    mcpConfig: source.mcpConfig ? normalizeMcpConfig(source.mcpConfig) : { ...DEFAULT_MCP_CONFIG, allowedDirs: [] },
    notifyOnBatchComplete: source.notifyOnBatchComplete !== false,
    windowBounds: validBounds
  };
}

/**
 * 纯函数：判定是否弹出 3 步首次引导。
 * 仅当「启动瞬间 settings.json 不存在（全新安装）」且 onboardingCompleted !== true 时返回 true，
 * 从 v2.x 升级的老用户（已有 settings.json）绝不弹窗打扰。
 */
export function shouldShowOnboarding(
  settingsFileExistedAtStartup: boolean,
  onboardingCompleted: boolean | undefined
): boolean {
  return !settingsFileExistedAtStartup && onboardingCompleted !== true;
}

/** 纯函数：判断原始配置是否为需要从 v1.x 迁移的旧版本 */
export function needsMigration(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const version = (raw as { schemaVersion?: unknown }).schemaVersion;
  return typeof version !== 'number' || version < CURRENT_SCHEMA_VERSION;
}

/** 迁移前备份旧文件为 *.v1.bak.json（已存在则不覆盖） */
export function backupLegacyFile(filePath: string, backupPath: string): boolean {
  if (!fs.existsSync(filePath) || fs.existsSync(backupPath)) return false;
  try {
    fs.copyFileSync(filePath, backupPath);
    return true;
  } catch (error) {
    console.error('备份旧配置失败:', error);
    return false;
  }
}

/** 将 v1.x 原始配置平滑迁移为 v2 结构，不覆盖用户已有字段 */
export function migrateSettings(raw: unknown): AppSettings {
  return normalizeSettings(raw);
}

export function getSettingsPath(userDataDir: string): string {
  return path.join(userDataDir, 'settings.json');
}

export function getSettingsBackupPath(userDataDir: string): string {
  return path.join(userDataDir, 'settings.v1.bak.json');
}

export function loadSettings(userDataDir: string): AppSettings {
  try {
    const file = getSettingsPath(userDataDir);
    if (!fs.existsSync(file)) return { ...DEFAULT_SETTINGS };
    const raw = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (needsMigration(raw)) {
      backupLegacyFile(file, getSettingsBackupPath(userDataDir));
      const migrated = migrateSettings(raw);
      fs.writeFileSync(file, JSON.stringify(migrated, null, 2), 'utf-8');
      return migrated;
    }
    return normalizeSettings(raw);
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
