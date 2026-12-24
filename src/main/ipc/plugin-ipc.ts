/**
 * 插件管理 IPC（v3.0 阶段 3；v3.4 增加一键导入与 configSchema 配置保存）。
 * 列出/启用/禁用插件与安全模式；所有状态变更均经用户显式触发。
 */
import { app, dialog, ipcMain, OpenDialogOptions, shell } from 'electron';
import * as fs from 'fs';
import {
  disableAllPlugins, getPluginsDir, scanPlugins, setPluginConfig, setPluginEnabled
} from '../plugin-loader';
import { importPluginFromDir, importPluginFromZip } from '../plugin-importer';
import { IpcContext } from './context';
import { assertNonEmptyString, assertObject } from './validate';

export function registerPluginIpc(ctx: IpcContext): void {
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

  /** v3.4：一键导入 .zip 插件（Zip Slip 校验，导入后默认禁用） */
  ipcMain.handle('plugin-import-zip', async () => {
    const options: OpenDialogOptions = {
      title: ctx.t('pluginImportZip'),
      properties: ['openFile'],
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    };
    const picked = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);
    if (picked.canceled || picked.filePaths.length === 0) return undefined;
    return importPluginFromZip(userData(), picked.filePaths[0]);
  });

  /** v3.4：从插件目录一键导入（必须包含合法 plugin.json，导入后默认禁用） */
  ipcMain.handle('plugin-import-dir', async () => {
    const options: OpenDialogOptions = {
      title: ctx.t('pluginImportDir'),
      properties: ['openDirectory']
    };
    const picked = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);
    if (picked.canceled || picked.filePaths.length === 0) return undefined;
    return importPluginFromDir(userData(), picked.filePaths[0]);
  });

  /** v3.4：保存 configSchema 表单配置（值经 schema 规范化后写入 plugin-configs.json） */
  ipcMain.handle('plugin-config-save', async (_event, id: string, values: unknown) => {
    assertNonEmptyString(id, '插件 ID');
    assertObject(values, '插件配置');
    return setPluginConfig(userData(), id, values);
  });
}
