export type FileFormat = 'pdf' | 'docx' | 'md' | 'html' | 'txt';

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
}

/** 本地偏好与窗口状态（userData/settings.json） */
export interface AppSettings {
  outputMode: OutputMode;
  customOutputDir: string;
  conflictStrategy: ConflictStrategy;
  pdfTheme: PdfTheme;
  pageSize: 'A4' | 'Letter';
  margins: 'narrow' | 'normal' | 'wide';
  lastTargetFormat: FileFormat;
  windowBounds?: { x: number; y: number; width: number; height: number };
}

export const DEFAULT_SETTINGS: AppSettings = {
  outputMode: 'downloads',
  customOutputDir: '',
  conflictStrategy: 'auto-number',
  pdfTheme: 'clean',
  pageSize: 'A4',
  margins: 'normal',
  lastTargetFormat: 'docx'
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
  kind: 'text' | 'markdown' | 'html' | 'pdf-pages';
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
