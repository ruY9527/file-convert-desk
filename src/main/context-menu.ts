import { execFileSync } from 'child_process';

const ROOT = 'HKCU\\Software\\Classes\\*\\shell\\FileConvertDesk';
const COMMAND = `${ROOT}\\command`;

export interface ContextMenuResult {
  ok: boolean;
  message: string;
}

/** 仅操作当前用户级 HKCU 键，无需管理员权限；非 Windows 平台返回引导说明 */
export function setWindowsContextMenu(enabled: boolean, appPath: string, label = '用文件转换助手转换'): ContextMenuResult {
  if (process.platform !== 'win32') {
    return { ok: false, message: 'macOS 请在 Finder 的「打开方式」或 Automator 快速操作中配置。' };
  }
  try {
    if (enabled) {
      execFileSync('reg', ['add', ROOT, '/ve', '/d', label, '/f'], { stdio: 'ignore' });
      execFileSync('reg', ['add', COMMAND, '/ve', '/d', `"${appPath}" --convert "%1"`, '/f'], { stdio: 'ignore' });
      return { ok: true, message: '已启用右键菜单' };
    }
    execFileSync('reg', ['delete', ROOT, '/f'], { stdio: 'ignore' });
    return { ok: true, message: '已清理右键菜单' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '写入用户级右键菜单失败' };
  }
}
