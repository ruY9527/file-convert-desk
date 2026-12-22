export type FileFormat =
  | 'pdf' | 'docx' | 'md' | 'html' | 'txt' | 'rtf'
  | 'png' | 'jpg' | 'webp'
  | 'xlsx' | 'csv' | 'pptx' | 'epub';

/** PDF 页面方向 */
export type PageOrientation = 'portrait' | 'landscape';

/** 图片资源导出策略：内联 Base64 或导出到同级 *_assets 目录 */
export type ImageExportMode = 'inline' | 'folder';

/** 界面语言（zh-CN 为类型基准） */
export type Locale = 'zh-CN' | 'zh-TW' | 'en-US' | 'ja-JP';

/** UI 外观主题模式（与 PDF 打印主题解耦） */
export type ThemeMode = 'system' | 'light' | 'dark';

/** 可选 AI 后处理任务 */
export type AiTask = 'fix-ocr' | 'structure-md' | 'repair-table' | 'summarize';

export interface FileInfo {
  /** 稳定唯一标识，用于 React 列表 key */
  id: string;
  path: string;
  name: string;
  format: FileFormat;
  size: number;
}

export function createFileInfo(path: string, name: string, format: FileFormat, size: number): FileInfo {
  return {
    id: `${path}:${Date.now()}:${Math.random().toString(36).slice(2)}`,
    path,
    name,
    format,
    size
  };
}

/** 输出位置快捷模式 */
export type OutputMode = 'same-dir' | 'downloads' | 'desktop' | 'custom';

/** 文件名冲突策略 */
export type ConflictStrategy = 'auto-number' | 'suffix-converted' | 'overwrite-confirm';

/** 内置 PDF 排版主题（零新增依赖，纯 CSS 模板） */
export type PdfTheme = 'clean' | 'academic' | 'dark-code';

export interface EpubMeta {
  title?: string;
  author?: string;
  language?: string;
}

export interface ConversionOptions {
  targetFormat: FileFormat;
  /** 目标目录（完整路径会自动由 outputPath 指定） */
  outputDir?: string;
  /** 输出位置快捷模式；浏览器环境仅作备注，实际由浏览器下载 */
  outputMode?: OutputMode;
  /** 不含扩展名的目标文件名 */
  filename?: string;
  /** 完整目标文件路径；优先级高于 outputDir / filename */
  outputPath?: string;
  /** 文件名冲突策略，默认自动追加序号 */
  conflictStrategy?: ConflictStrategy;
  /** 用户已二次确认覆盖时传入，仅对 overwrite-confirm 生效 */
  allowOverwrite?: boolean;
  /** 加密 PDF 的临时密码，仅在本次转换内存中传递，绝不持久化 */
  password?: string;
  pageSize?: 'A4' | 'Letter' | 'Custom';
  margins?: 'narrow' | 'normal' | 'wide';
  pdfTheme?: PdfTheme;
  pdfQuality?: 'standard' | 'high';
  /** PDF 页面方向；宽表格等场景可指定 landscape */
  pageOrientation?: PageOrientation;
  /** 生成 EPUB 时的可选元数据 */
  epubMeta?: EpubMeta;
  /** 图片资源导出策略（v1.2 前置字段，默认 inline） */
  imageExportMode?: ImageExportMode;
  /** 是否启用 OCR（v1.2 前置字段；默认关闭，本版本不内置 OCR 引擎） */
  ocrEnabled?: boolean;
  /** OCR 语言（v1.2 前置字段） */
  ocrLang?: string;
  /** PDF 指定页码范围，如 1-3, 5, 8-10（v1.2 前置字段） */
  pageRanges?: string;
  /** 本次转换可勾选的 AI 后处理任务（默认空，不触发任何 AI 请求） */
  aiTasks?: AiTask[];
}

/** 可选 AI 辅助排版配置（默认关闭，关闭时零网络请求） */
export interface AiConfig {
  enabled: boolean;
  /** OpenAI Chat Completions 兼容地址，如 http://localhost:11434/v1 */
  baseUrl: string;
  model: string;
  /** 经 safeStorage 加密后的 Base64 密钥；本地模型可留空 */
  apiKeyEncrypted?: string;
  /** 允许执行的 AI 任务集合 */
  tasks: AiTask[];
}

/** 热文件夹自动转换规则 */
export interface WatchFolderRule {
  id: string;
  enabled: boolean;
  inputDir: string;
  outputDir: string;
  presetId: string;
  moveProcessedTo?: string;
}

/** 本地偏好与窗口状态（userData/settings.json） */
export interface AppSettings {
  schemaVersion: 2;
  outputMode: OutputMode;
  customOutputDir: string;
  conflictStrategy: ConflictStrategy;
  pdfTheme: PdfTheme;
  pageSize: 'A4' | 'Letter';
  defaultOrientation: PageOrientation;
  margins: 'narrow' | 'normal' | 'wide';
  imageExportMode: ImageExportMode;
  lastTargetFormat: FileFormat;
  locale: Locale;
  themeMode: ThemeMode;
  /** 统一任务队列并发数：1 低占用 / 2 标准 / 4 高性能 */
  concurrency: 1 | 2 | 4;
  /** 迷你悬浮窗全局快捷键（默认关闭） */
  miniWindowShortcut?: string;
  /** Windows 用户级右键菜单（默认关闭） */
  contextMenuEnabled: boolean;
  aiConfig: AiConfig;
  watchFolders: WatchFolderRule[];
  windowBounds?: { x: number; y: number; width: number; height: number };
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  enabled: false,
  baseUrl: 'http://localhost:11434/v1',
  model: '',
  tasks: []
};

export const DEFAULT_SETTINGS: AppSettings = {
  schemaVersion: 2,
  outputMode: 'downloads',
  customOutputDir: '',
  conflictStrategy: 'auto-number',
  pdfTheme: 'clean',
  pageSize: 'A4',
  defaultOrientation: 'portrait',
  margins: 'normal',
  imageExportMode: 'inline',
  lastTargetFormat: 'docx',
  locale: 'zh-CN',
  themeMode: 'system',
  concurrency: 2,
  miniWindowShortcut: undefined,
  contextMenuEnabled: false,
  aiConfig: DEFAULT_AI_CONFIG,
  watchFolders: []
};

/** 系统真实路径，由主进程通过 app.getPath 获取 */
export interface SystemPaths {
  downloads: string;
  desktop: string;
  userData: string;
}

/** 文件夹递归扫描结果 */
export interface FolderScanResult {
  files: string[];
  ignoredCount: number;
  truncated: boolean;
}

/** 只读预览内容 */
export interface PreviewContent {
  kind: 'text' | 'markdown' | 'html' | 'pdf-pages' | 'table';
  content: string;
  truncated: boolean;
  notice?: string;
  pageCount?: number;
}

/** 转换历史条目 */
export interface HistoryEntry {
  id: string;
  sourcePath: string;
  sourceName: string;
  sourceFormat: FileFormat;
  targetFormat: FileFormat;
  outputPath?: string;
  status: 'success' | 'error';
  error?: string;
  duration?: number;
  createdAt: string;
  /** 历史记录结构版本，v2 起为 2 */
  schemaVersion?: number;
}

/** 转换预设 */
export interface ConversionPreset {
  id: string;
  name: string;
  description?: string;
  builtin?: boolean;
  targetFormat: FileFormat;
  options: Partial<ConversionOptions>;
  createdAt: string;
  updatedAt: string;
}

/** PDF 工具箱：水印配置 */
export interface PdfWatermarkOptions {
  text: string;
  fontSize?: number;
  opacity?: number;
  /** 十六进制颜色，如 #808080 */
  color?: string;
  /** 旋转角度（度） */
  rotate?: number;
  /** 居中单条或全页平铺 */
  layout?: 'center' | 'tile';
}

/** PDF 工具箱：拆分模式 */
export type PdfSplitMode = 'extract-single' | 'split-multiple';

/** PDF 标准元数据（v2.1 阶段 3 读写/清空） */
export interface PdfMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string[];
  creator?: string;
  producer?: string;
  creationDate?: Date;
  modDate?: Date;
}

/** 由转换器产出、需交由主进程 printToPDF 渲染的中间 HTML */
export interface PdfHtmlOutput {
  kind: 'pdf-html';
  html: string;
  options: ConversionOptions;
}

/** 转换器能力声明：由策略注册表动态生成前端下拉框 */
export interface ConverterAdapter {
  format: FileFormat;
  supportedTargets: FileFormat[];
  /** 读取源文件并写出目标字节；PDF 目标可返回 PdfHtmlOutput 交由注册表统一渲染 */
  convert: (
    inputPath: string,
    targetFormat: FileFormat,
    options: ConversionOptions,
    htmlToPdf?: HtmlToPdfRenderer
  ) => Promise<Buffer | PdfHtmlOutput>;
}

/** Electron 主进程注入的 HTML → PDF 渲染器（返回真实 PDF Buffer） */
export type HtmlToPdfRenderer = (html: string, options?: ConversionOptions) => Promise<Buffer>;

export interface ConversionResult {
  success: boolean;
  outputPath?: string;
  error?: string;
  duration?: number;
  /** 结构化错误码，用于前端弹窗交互（如覆盖确认、PDF 密码） */
  code?: 'OVERWRITE_CONFIRM_REQUIRED' | 'PASSWORD_REQUIRED' | 'PASSWORD_INCORRECT';
  /** 冲突时待覆盖的候选路径，供确认后重试 */
  candidatePath?: string;
}

export interface ConversionProgress {
  status: 'reading' | 'converting' | 'writing' | 'completed' | 'error';
  progress: number;
  message?: string;
}

export type ConversionCallback = (progress: ConversionProgress) => void;
