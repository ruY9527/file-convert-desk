import { OutputMode } from '../types';

/** 输出位置解析所需的系统路径集合（纯数据，不依赖 Electron） */
export interface OutputDirCandidates {
  downloads?: string;
  desktop?: string;
  appDatas?: string;
  appDatasWritable?: boolean;
  customOutputDir?: string;
}

/**
 * 纯函数：把 outputMode + 系统路径解析为真实输出目录。
 * - same-dir 返回 undefined（由调用方使用源文件所在目录）
 * - app-datas 在不可写时平滑降级到 downloads（兼容旧配置与只读安装目录）
 * - 其余模式兜底 downloads，确保始终有可写落点
 */
export function resolveOutputDirFromMode(
  mode: OutputMode | undefined,
  paths: OutputDirCandidates
): string | undefined {
  switch (mode) {
    case 'same-dir':
      return undefined;
    case 'app-datas':
      return paths.appDatasWritable === false
        ? paths.downloads
        : (paths.appDatas || paths.downloads);
    case 'desktop':
      return paths.desktop || paths.downloads;
    case 'custom':
      return paths.customOutputDir || paths.downloads;
    case 'downloads':
    default:
      return paths.downloads;
  }
}
