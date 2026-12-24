/**
 * 插件管理 IPC（v3.0 阶段 3）。
 * 列出/启用/禁用插件与安全模式；所有状态变更均经用户显式触发。
 */
import { app, ipcMain, shell } from 'electron';
import * as fs from 'fs';
import {
  disableAllPlugins, getPluginsDir, scanPlugins, setPluginEnabled
} from '../plugin-loader';
import { IpcContext } from './context';
import { assertNonEmptyString } from './validate';

export function registerPluginIpc(_ctx: IpcContext): void {
  const userData = () => app.getPath('userData');

  ipcMain.handle('plugin-list', async () => scanPlugins(userData()));

  ipcMain.handle('plugin-set-enabled', async (_event, id: string, enabled: boolean) => {
    return setPluginEnabled(userData(), assertNonEmptyString(id, '插件 ID'), enabled === true);
  });

  ipcMain.handle('plugin-disable-all', async () => disableAllPlugins(userData()));

  /** 打开插件目录，方便用户手动放入/移除本地插件 */
  ipcMain.handle('plugin-open-dir', async () => {
    const dir = getPluginsDir(userData());
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  });
}
