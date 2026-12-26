export type FileFormat =
  | 'pdf' | 'docx' | 'md' | 'html' | 'txt' | 'rtf'
  | 'png' | 'jpg' | 'webp' | 'svg' | 'bmp'
  | 'xlsx' | 'csv' | 'pptx' | 'epub' | 'eml'
  // v3.1 新格式矩阵
  | 'srt' | 'vtt' | 'opml' | 'ics' | 'vcf'
  | 'odt' | 'ods' | 'odp'
  | 'json' | 'yaml' | 'xml' | 'tsv';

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
  /** 批量扫文件夹时相对于所选根目录的子目录（v2.2 阶段 1） */
  relativeDir?: string;
  /** 源文件最后修改时间（v3.2 防重复：用于近期已完成软提醒指纹校验） */
  mtimeMs?: number;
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

/** 输出位置快捷模式（app-datas 为当前安装目录下的 datas 文件夹，不可写时降级 downloads） */
export type OutputMode = 'app-datas' | 'same-dir' | 'downloads' | 'desktop' | 'custom';

/** 文件名冲突策略 */
export type ConflictStrategy = 'auto-number' | 'suffix-converted' | 'overwrite-confirm';

/** 批量扫文件夹时的输出目录结构（v2.2 阶段 1） */
export type FolderOutputMode = 'flat' | 'preserve';

/** 批量命名模板上下文（v2.2 阶段 1） */
export interface FilenameTemplateVars {
  name: string;
  target: string;
  index: number;
  date?: Date;
}

/** 内置 PDF 排版主题（零新增依赖，纯 CSS 模板） */
export type PdfTheme = 'clean' | 'academic' | 'dark-code';

export interface EpubMeta {
  title?: string;
  author?: string;
  language?: string;
}

/** PDF 页眉/页脚/页码（v2.2 阶段 3，对接 printToPDF） */
export interface PdfHeaderFooterOptions {
  enabled: boolean;
  /** 支持 {title} / {date} */
  headerText?: string;
  footerText?: string;
  showPageNumbers?: boolean;
  hideOnFirstPage?: boolean;
}

/** 工具箱串联流水线选项（合并 → 水印 → 加密） */
export interface PipelineOptions {
  watermark?: PdfWatermarkOptions;
  encryptPassword?: string;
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
  /** 批量命名模板（如 {name}_{index:03d}）；未设置则沿用原文件名 */
  filenameTemplate?: string;
  /** 批量序号（1-based），供 {index} 占位符使用 */
  fileIndex?: number;
  /** 批量扫文件夹时文件相对于所选根目录的子目录路径 */
  relativeDir?: string;
  /** 目录结构模式：平坦 / 保留相对层级 */
  folderOutputMode?: FolderOutputMode;
  /** PDF 页眉/页脚/页码 */
  pdfHeaderFooter?: PdfHeaderFooterOptions;
  /** 自定义 CSS 注入（已移除外部网络引用） */
  customCss?: string;
  /** DOCX 中文排版样式 */
  docxStyle?: DocxStyleOptions;
  /** v3.1 字幕整体时间轴偏移（毫秒，正负均可，结果钳位 >= 0） */
  subtitleOffsetMs?: number;
  /** v3.1 字幕导出文稿时是否去掉时间轴，默认 true */
  subtitleStripTimestamps?: boolean;
  /** v3.1 字幕导出文稿时按句末标点合并自然段，默认 true */
  subtitleMergeSentences?: boolean;
  /** v3.1 图片输出质量 60~100，默认 85 */
  imageQuality?: number;
  /** v3.1 SVG 光栅化倍率 1~4，默认 2 */
  svgScale?: 1 | 2 | 3 | 4;
  /** v3.1 透明通道转白底，默认 true */
  imageWhiteBackground?: boolean;
  /** v3.1 图片最大宽度等比缩放（像素） */
  imageMaxWidth?: number;
  /** v3.1 OPML ↔ Markdown 输出风格：list 缩进列表 / heading 标题层级 */
  opmlStyle?: 'list' | 'heading';
  /** v3.1 结构化数据 Pretty 格式化（false 为紧凑压缩），默认 true */
  jsonPretty?: boolean;
}

/** DOCX 中文排版选项（v2.2 阶段 3） */
export interface DocxStyleOptions {
  fontFamily?: string;
  fontSize?: number;
  lineSpacing?: number;
  firstLineIndentChars?: number;
}

/** 可选后处理脚本钩子（默认完全关闭，开启需显式风险确认） */
export interface HookConfig {
  enabled: boolean;
  scriptPath: string;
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
  /** v5.3：支持绑定跨阶段工作流（缺省按 preset 处理，100% 向下兼容） */
  actionType?: 'preset' | 'workflow';
  workflowId?: string;
  moveProcessedTo?: string;
}

/** 定时归档任务计划（v2.8 阶段 4） */
export type ScheduleSpec =
  | { kind: 'daily'; hour: number; minute: number }
  | { kind: 'interval'; hours: number };

export interface ScheduledTaskRule {
  id: string;
  name: string;
  enabled: boolean;
  inputDir: string;
  outputDir: string;
  presetId: string;
  /** v5.3：支持绑定跨阶段工作流（缺省按 preset 处理，100% 向下兼容） */
  actionType?: 'preset' | 'workflow';
  workflowId?: string;
  schedule: ScheduleSpec;
  lastRunAt?: string;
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
  /** v4.2：自定义快捷键映射（actionId -> 规范化组合键） */
  customShortcuts?: Record<string, string>;
  /** v5.2/v5.3：工具箱常用星标置顶（可选同步至团队规范包） */
  pinnedTools?: { pdf?: string[]; docs?: string[] };
  /** Windows 用户级右键菜单（默认关闭） */
  contextMenuEnabled: boolean;
  /** 批量输出目录结构：平坦 / 保留相对层级（默认 flat） */
  folderOutputMode: FolderOutputMode;
  /** 批量命名模板（默认空，沿用原文件名） */
  filenameTemplate: string;
  /** PDF 页眉/页脚/页码（默认关闭） */
  pdfHeaderFooter: PdfHeaderFooterOptions;
  /** 自定义 CSS 注入（默认空） */
  customCss: string;
  /** DOCX 中文排版（默认不缩进） */
  docxStyle: DocxStyleOptions;
  /** 主转换后处理：多文件目标均为 PDF 时合并为单个 PDF */
  mergeOutputToSinglePdf: boolean;
  /** 主转换后处理：多文件输出打包为 ZIP */
  zipOutputs: boolean;
  /** 主转换后处理：完成后打开输出目录 */
  openOutputDirAfterDone: boolean;
  aiConfig: AiConfig;
  watchFolders: WatchFolderRule[];
  /** 首页快捷工作台折叠偏好（v2.5 阶段 4） */
  homeQuickPanelCollapsed?: boolean;
  /** 侧边栏折叠偏好（v2.6 阶段 3，60px 居中图标栏） */
  sidebarCollapsed?: boolean;
  /** 可选后处理脚本钩子（默认关闭） */
  postProcessHook?: HookConfig;
  /** 最近一次已展示 What's New 的版本号（v2.7 阶段 4） */
  lastSeenVersion?: string;
  /** 定时归档任务规则（v2.8 阶段 4） */
  scheduledTasks?: ScheduledTaskRule[];
  /** 3 步首次引导是否已完成（v3.0 阶段 1）：老用户升级后不弹，仅全新安装触发 */
  onboardingCompleted?: boolean;
  /** v3.2：是否对「近期已完成且未修改」文件弹出软提醒（进行中强去重始终保留） */
  warnDuplicateCompleted?: boolean;
  /** v3.3 阶段 3：本地 MCP Server 配置（默认关闭且默认空白名单） */
  mcpConfig: McpConfig;
  /** v3.3 阶段 4：批量完成聚合系统通知（默认开启） */
  notifyOnBatchComplete?: boolean;
  windowBounds?: { x: number; y: number; width: number; height: number };
}

/** v3.3 阶段 3：本地 MCP Server 安全配置 */
export interface McpConfig {
  enabled: boolean;
  allowedDirs: string[];
}

export const DEFAULT_MCP_CONFIG: McpConfig = { enabled: false, allowedDirs: [] };

export const DEFAULT_AI_CONFIG: AiConfig = {
  enabled: false,
  baseUrl: 'http://localhost:11434/v1',
  model: '',
  tasks: []
};

export const DEFAULT_SETTINGS: AppSettings = {
  schemaVersion: 2,
  outputMode: 'app-datas',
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
  customShortcuts: undefined,
  contextMenuEnabled: false,
  folderOutputMode: 'flat',
  filenameTemplate: '',
  pdfHeaderFooter: { enabled: false },
  customCss: '',
  docxStyle: { firstLineIndentChars: 0 },
  mergeOutputToSinglePdf: false,
  zipOutputs: false,
  openOutputDirAfterDone: false,
  aiConfig: DEFAULT_AI_CONFIG,
  watchFolders: [],
  scheduledTasks: [],
  homeQuickPanelCollapsed: false,
  sidebarCollapsed: false,
  postProcessHook: { enabled: false, scriptPath: '' },
  onboardingCompleted: false,
  warnDuplicateCompleted: true,
  mcpConfig: { ...DEFAULT_MCP_CONFIG, allowedDirs: [] },
  notifyOnBatchComplete: true
};

/** 系统真实路径，由主进程通过 app.getPath 获取 */
export interface SystemPaths {
  downloads: string;
  desktop: string;
  userData: string;
  /** 当前安装目录（打包后）或项目根目录（开发模式）下的 datas 文件夹 */
  appDatas: string;
  /** datas 目录是否成功创建且可写；false 时输出会平滑降级到 downloads */
  appDatasWritable?: boolean;
}

/** 文件夹递归扫描结果 */
export interface FolderScanResult {
  files: string[];
  /** 与 files 一一对应的相对根目录子目录（如 a/b，根目录为空字符串） */
  relativeDirs: string[];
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
  /** 星标收藏（v2.8：收藏记录免于 30 天清理与 500 条裁剪） */
  starred?: boolean;
  /** 自定义标签（v2.8） */
  tags?: string[];
  /** 用户备注（v2.8） */
  note?: string;
  /** v3.2：源文件指纹（正则化 mtimeMs + size），旧记录缺失时不触发软拦截 */
  sourceMtimeMs?: number;
  sourceSize?: number;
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

/** PDF 转图片选项（v2.2 阶段 1） */
export interface PdfToImageOptions {
  inputPath: string;
  outputDir: string;
  format: 'png' | 'jpg';
  quality?: number;
  scale?: 1.5 | 2 | 3;
  pageRanges?: string;
  mode: 'files' | 'zip' | 'long-image';
  password?: string;
}

export interface PdfToImageResult {
  outputs: string[];
  pageCount: number;
  scale: number;
}

/** PDF 页面可视化整理：单页操作规格（v2.2 阶段 2） */
export interface PageSpec {
  /** 0-based 原页码 */
  sourceIndex: number;
  /** 叠加旋转角度（度） */
  rotation: 0 | 90 | 180 | 270;
  deleted?: boolean;
}

/** PDF 加密选项 */
export interface EncryptPdfOptions {
  ownerPassword?: string;
  /** 允许用户执行的操作权限；不传则默认全部允许 */
  permissions?: {
    printing?: boolean;
    modifying?: boolean;
    copying?: boolean;
    annotating?: boolean;
  };
}

/** 图片批量合成 PDF 参数（v2.3 阶段 1） */
export interface ImagesToPdfOptions {
  inputPaths: string[];
  outputPath: string;
  pageMode: 'fit-image' | 'A4' | 'Letter';
  margin: 'none' | 'narrow' | 'normal';
  autoRotate: boolean;
  jpegQuality?: number;
}

/** PDF 压缩档位（v2.3 阶段 1） */
export type CompressionPreset = 'light' | 'balanced' | 'extreme';

export interface PdfCompressOptions {
  inputPath: string;
  outputPath: string;
  preset: CompressionPreset;
  password?: string;
}

export interface PdfCompressResult {
  outputPath: string;
  originalSize: number;
  compressedSize: number;
  savedPercent: number;
  keptOriginal: boolean;
  warning?: string;
}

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

/** 转换质量体检报告告警（v2.3 阶段 3） */
export interface ConversionWarning {
  code: string;
  message: string;
}

/** 转换质量体检报告（v2.3 阶段 3） */
export interface ConversionReport {
  inputSize: number;
  outputSize: number;
  /** 负数表示减小百分比，如 -85.2 表示减少 85.2% */
  sizeDeltaPercent: number;
  inputPages?: number;
  outputPages?: number;
  warnings: ConversionWarning[];
}

export interface ConversionResult {
  success: boolean;
  outputPath?: string;
  error?: string;
  duration?: number;
  /** 结构化错误码，用于前端弹窗交互（如覆盖确认、PDF 密码） */
  code?: 'OVERWRITE_CONFIRM_REQUIRED' | 'PASSWORD_REQUIRED' | 'PASSWORD_INCORRECT';
  /** 冲突时待覆盖的候选路径，供确认后重试 */
  candidatePath?: string;
  /** 转换质量体检报告（默认折叠，不打扰普通用户） */
  report?: ConversionReport;
  /** v3.2：后台自动化静默去重命中时返回，调用方据此跳过历史与通知 */
  skippedAsDuplicate?: boolean;
}

export interface ConversionProgress {
  status: 'reading' | 'converting' | 'writing' | 'completed' | 'error';
  progress: number;
  message?: string;
}

export type ConversionCallback = (progress: ConversionProgress) => void;
