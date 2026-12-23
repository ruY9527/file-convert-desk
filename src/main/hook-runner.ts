/**
 * 可选后处理脚本钩子（v2.5 阶段 4）
 * 默认完全关闭；严禁拼接 shell 字符串，强制使用 execFile 数组传参并带 30s 超时保护。
 */
import { execFile, ExecFileOptions } from 'child_process';
import * as fs from 'fs';
import { HookConfig } from '../types';

export const HOOK_TIMEOUT_MS = 30000;
export type { HookConfig };
export const DEFAULT_HOOK_CONFIG: HookConfig = { enabled: false, scriptPath: '' };

export interface HookRunResult {
  ran: boolean;
  code?: number | null;
  stdout?: string;
  stderr?: string;
  error?: string;
}

/** 归一化配置：任何异常字段都回退为「完全关闭」 */
export function normalizeHookConfig(raw: unknown): HookConfig {
  const source = raw && typeof raw === 'object' ? raw as Partial<HookConfig> : {};
  return {
    enabled: source.enabled === true && typeof source.scriptPath === 'string' && source.scriptPath.trim().length > 0,
    scriptPath: typeof source.scriptPath === 'string' ? source.scriptPath : ''
  };
}

/**
 * 执行用户显式启用的本地后处理脚本。
 * 参数固定为 [outputPath, sourcePath, targetFormat]，绝不经过 shell 解析，防止命令注入。
 * 脚本失败仅记录日志并向上返回结构化结果，不影响已完成的转换结果。
 */
export function runPostProcessHook(
  config: HookConfig,
  outputPath: string,
  sourcePath: string,
  targetFormat: string,
  log?: (message: string) => void,
  runner: typeof execFile = execFile
): Promise<HookRunResult> {
  const normalized = normalizeHookConfig(config);
  if (!normalized.enabled) return Promise.resolve({ ran: false });
  const scriptPath = normalized.scriptPath;
  if (!fs.existsSync(scriptPath) || !fs.statSync(scriptPath).isFile()) {
    return Promise.resolve({ ran: false, error: '后处理脚本不存在' });
  }
  const args = [outputPath, sourcePath, targetFormat];
  const options: ExecFileOptions = {
    timeout: HOOK_TIMEOUT_MS,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
    shell: false
  };
  return new Promise<HookRunResult>(resolve => {
    runner(scriptPath, args, options, (error, stdout, stderr) => {
      if (stderr) log?.(`[hook] stderr: ${String(stderr).slice(0, 2000)}`);
      if (error) {
        const message = error instanceof Error ? error.message : String(error);
        log?.(`[hook] failed: ${message.slice(0, 500)}`);
        resolve({ ran: true, error: message.slice(0, 500), stdout: String(stdout || ''), stderr: String(stderr || '') });
        return;
      }
      log?.(`[hook] ok: ${scriptPath}`);
      resolve({ ran: true, code: 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}
