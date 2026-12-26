/**
 * 主进程 IPC 统一注册入口。
 * 按领域拆分为 5 个独立模块，由主入口构造 IpcContext 后一次性注册。
 */
import { IpcContext } from './context';
import { registerConvertIpc } from './convert-ipc';
import { registerPdfIpc } from './pdf-ipc';
import { registerHistoryPresetIpc } from './history-preset-ipc';
import { registerAutomationIpc } from './automation-ipc';
import { registerSystemIpc } from './system-ipc';
import { registerProjectIpc } from './project-ipc';
import { registerPluginIpc } from './plugin-ipc';
import { createLocalApiManager, registerLocalApiIpc } from './local-api-ipc';
import { registerMcpIpc } from './mcp-ipc';
import { registerWorkbenchIpc } from './workbench-ipc';
import { LocalApiManager } from '../local-api';

export function registerAllIpc(ctx: IpcContext): LocalApiManager {
  registerConvertIpc(ctx);
  registerPdfIpc(ctx);
  registerHistoryPresetIpc(ctx);
  registerAutomationIpc(ctx);
  registerProjectIpc(ctx);
  registerPluginIpc(ctx);
  registerSystemIpc(ctx);
  const localApi = createLocalApiManager(ctx);
  registerLocalApiIpc(localApi);
  registerMcpIpc();
  registerWorkbenchIpc();
  return localApi;
}

export { IpcContext } from './context';
export { cleanupAllZipTempDirs } from './convert-ipc';
export { watchManager, scheduler, startScheduler, syncWatchers } from './automation-ipc';
