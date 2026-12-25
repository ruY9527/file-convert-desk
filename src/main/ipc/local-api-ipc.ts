/**
 * 本地回环 API 管理 IPC（v3.0 阶段 4）。
 * 默认完全关闭；仅用户显式启用后才监听 127.0.0.1。
 */
import { app, ipcMain } from 'electron';
import { LocalApiManager } from '../local-api';
import { listPresets } from '../preset-store';
import { IpcContext } from './context';
import { runProjectBuild } from './project-ipc';

export function createLocalApiManager(ctx: IpcContext): LocalApiManager {
  return new LocalApiManager(
    () => app.getPath('userData'),
    () => app.getVersion(),
    ctx.jobQueue,
    () => listPresets(app.getPath('userData')),
    (projectId, force) => runProjectBuild(ctx, app.getPath('userData'), projectId, force)
  );
}

export function registerLocalApiIpc(manager: LocalApiManager): void {
  ipcMain.handle('local-api-status', async () => manager.getStatus());

  ipcMain.handle('local-api-set-enabled', async (_event, enabled: boolean, port?: number) => {
    if (enabled === true) {
      const chosen = typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535
        ? port : undefined;
      return manager.start(chosen);
    }
    await manager.stop();
    return manager.getStatus();
  });

  ipcMain.handle('local-api-regenerate-token', async () => manager.regenerateToken());
}
