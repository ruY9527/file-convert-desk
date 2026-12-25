/**
 * v3.0 阶段 3：轻量本地插件接口规范。
 * v3.4：支持 configSchema 声明式配置（string / number / boolean / select）。
 * 仅支持本地 userData/plugins/ 下的 post-processor 与 converter 两类插件；
 * 新发现/新导入插件默认 disabled，需用户在「设置 → 插件」显式信任启用。
 */
import type { FileFormat } from './index';

export type PluginKind = 'post-processor' | 'converter';

export type PluginConfigFieldType = 'string' | 'number' | 'boolean' | 'select';
export type PluginConfigValue = string | number | boolean;
export type PluginConfigValues = Record<string, PluginConfigValue>;

export interface PluginConfigOption {
  value: string;
  label: string;
}

/** plugin.json 中声明的单个配置字段；由设置页动态渲染表单并注入 ctx.config */
export interface PluginConfigField {
  key: string;
  label: string;
  type: PluginConfigFieldType;
  default?: PluginConfigValue;
  description?: string;
  placeholder?: string;
  options?: PluginConfigOption[];
  min?: number;
  max?: number;
  step?: number;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  kind: PluginKind;
  entry: string;
  description?: string;
  configSchema?: PluginConfigField[];
}

/**
 * v3.7 阶段 4：插件运行健康统计（仅保存在主进程内存中，重启后清零）。
 * 用于设置页插件卡片角标，帮助快速定位慢插件或异常插件。
 */
export interface PluginHealthStats {
  pluginId: string;
  /** 总调用次数 */
  calls: number;
  succeeded: number;
  failed: number;
  /** 累计耗时（毫秒） */
  totalMs: number;
  /** 平均耗时（毫秒，保留两位小数） */
  avgMs: number;
  lastError?: string;
  /** 最近一次调用时间（ISO 字符串） */
  lastRunAt?: string;
}

export interface PluginDescriptor extends PluginManifest {
  /** 插件目录绝对路径（由扫描器填充） */
  dir: string;
  /** 是否经用户显式信任启用（默认 false） */
  enabled: boolean;
  /** 当前生效的配置值（已与默认值合并） */
  config?: PluginConfigValues;
  /** 清单加载/校验错误（若有） */
  error?: string;
  /** v3.7 阶段 4：运行时健康统计（未运行过则为空） */
  health?: PluginHealthStats;
}

export interface PluginLogger {
  (message: string): void;
}

export interface PostProcessorContext {
  inputPath: string;
  outputPath: string;
  targetFormat: FileFormat;
  logger: PluginLogger;
  /** v3.4：按 configSchema 规范化后的配置值 */
  config?: PluginConfigValues;
}

export interface PostProcessorPlugin {
  onAfterConvert(ctx: PostProcessorContext): Promise<void>;
}

export interface ConverterContext {
  inputPath: string;
  outputPath: string;
  targetFormat: FileFormat;
  logger: PluginLogger;
  config?: PluginConfigValues;
}

export interface ConverterPlugin {
  id: string;
  inputExtensions: string[];
  targetFormats: FileFormat[];
  convert(ctx: ConverterContext): Promise<Buffer>;
}
