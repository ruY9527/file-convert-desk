/**
 * v3.3 阶段 3：本地 MCP Server 设置页 IPC。
 * 仅提供客户端配置 JSON 生成与一键复制；启停与白名单通过通用 updateSettings 持久化。
 */
import { app, clipboard, ipcMain } from 'electron';
import * as path from 'path';
import { buildMcpClientConfig } from '../mcp-server';
import { loadSettings } from '../settings-store';

export function getMcpClientConfigJson(): string {
  const cliPath = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar', 'dist', 'cli', 'index.js')
    : path.resolve(__dirname, '../../cli/index.js');
  return JSON.stringify(buildMcpClientConfig({
    execPath: process.execPath,
    cliPath,
    electronRuntime: true,
    packaged: app.isPackaged
  }), null, 2);
}

export function registerMcpIpc(): void {
  ipcMain.handle('mcp-get-client-config', async () => getMcpClientConfigJson());
  ipcMain.handle('mcp-copy-client-config', async () => {
    try {
      clipboard.writeText(getMcpClientConfigJson());
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.handle('mcp-get-settings', async () => loadSettings(app.getPath('userData')).mcpConfig);
}
