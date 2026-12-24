/**
 * 默认输出目录 `<安装目录>/datas` 的路径计算、自动创建与可写性探测。
 * 打包后基于 app.getPath('exe') 所在目录，开发模式基于 process.cwd()；
 * 若安装目录只读（如 C:\Program Files\ 或 /Applications/*.app），
 * 则平滑降级到 downloads，并把 appDatasWritable 置为 false 供 UI 温和提示。
 */
import * as fs from 'fs';
import * as path from 'path';
import { SystemPaths } from '../types';

/** 纯函数：根据运行环境计算 datas 候选目录 */
export function computeAppDatasDir(isPackaged: boolean, exePath: string, cwd: string): string {
  return isPackaged
    ? path.join(path.dirname(exePath), 'datas')
    : path.join(cwd, 'datas');
}

/** 尝试创建目录并写入一次性探针文件验证真实可写性（含 Windows 只读目录场景） */
type WritableFsApi = Pick<typeof fs, 'mkdirSync' | 'accessSync' | 'writeFileSync' | 'unlinkSync' | 'constants'>;

export function isDirWritable(dir: string, fsApi: WritableFsApi = fs): boolean {
  try {
    fsApi.mkdirSync(dir, { recursive: true });
    fsApi.accessSync(dir, fsApi.constants.W_OK);
    const probe = path.join(dir, `.fcd-write-probe-${process.pid}-${Date.now()}.tmp`);
    fsApi.writeFileSync(probe, '');
    fsApi.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

export interface AppDatasInfo {
  appDatas: string;
  appDatasWritable: boolean;
}

/** 计算并探测 datas 目录；纯探测无副作用残留（探针文件立即清理） */
export function probeAppDatas(
  isPackaged: boolean,
  exePath: string,
  cwd: string,
  fsApi?: WritableFsApi
): AppDatasInfo {
  const appDatas = computeAppDatasDir(isPackaged, exePath, cwd);
  return { appDatas, appDatasWritable: isDirWritable(appDatas, fsApi) };
}

/** 组装系统路径（含 datas 与其可写性），供 get-system-paths 与后端输出路径解析共用 */
export function getSystemPathsWithDatas(
  downloads: string,
  desktop: string,
  userData: string,
  info: AppDatasInfo
): SystemPaths {
  return {
    downloads,
    desktop,
    userData,
    appDatas: info.appDatas,
    appDatasWritable: info.appDatasWritable
  };
}
