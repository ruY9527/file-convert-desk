/**
 * v3.0 阶段 3：轻量本地插件接口规范。
 * 仅支持本地 userData/plugins/ 下的 post-processor 与 converter 两类插件；
 * 新发现插件默认 disabled，需用户在「设置 → 插件」显式信任启用。
 */
import type { FileFormat } from './index';

export type PluginKind = 'post-processor' | 'converter';

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  kind: PluginKind;
  entry: string;
  description?: string;
}

export interface PluginDescriptor extends PluginManifest {
  /** 插件目录绝对路径（由扫描器填充） */
  dir: string;
  /** 是否经用户显式信任启用（默认 false） */
  enabled: boolean;
  /** 清单加载/校验错误（若有） */
  error?: string;
}

export interface PluginLogger {
  (message: string): void;
}

export interface PostProcessorContext {
  inputPath: string;
  outputPath: string;
  targetFormat: FileFormat;
  logger: PluginLogger;
}

export interface PostProcessorPlugin {
  onAfterConvert(ctx: PostProcessorContext): Promise<void>;
}

export interface ConverterContext {
  inputPath: string;
  outputPath: string;
  targetFormat: FileFormat;
  logger: PluginLogger;
}

export interface ConverterPlugin {
  id: string;
  inputExtensions: string[];
  targetFormats: FileFormat[];
  convert(ctx: ConverterContext): Promise<Buffer>;
}
