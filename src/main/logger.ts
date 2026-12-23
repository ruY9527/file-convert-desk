/**
 * 结构化诊断日志与脱敏诊断包（v2.2 阶段 4）。
 * 按天/大小滚动写入 userData/logs/，保留最近 7 天、单文件不超过 5MB；
 * 导出诊断包时统一正则脱敏用户主目录、密码字段与 API Key。
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export type LogLevel = 'info' | 'warn' | 'error';

export const MAX_LOG_BYTES = 5 * 1024 * 1024;
export const KEEP_LOG_DAYS = 7;
const MAX_LOG_LINES = 5000;

/**
 * 脱敏文本：替换用户主目录为 <HOME>、密码/API Key 字段值、以及常见密钥形态。
 * 纯函数，便于单元测试验证无敏感信息残留。
 */
export function redactSensitive(input: string): string {
  let text = String(input || '');
  const home = (os.homedir() || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (home) {
    // 同时兼容 Windows 反斜杠与正斜杠路径
    const escaped = home.replace(/\\\\/g, '[\\\\/]');
    try {
      text = text.replace(new RegExp(escaped, 'gi'), '<HOME>');
    } catch {
      // 正则构造失败时跳过主目录替换
    }
  }
  // Windows 用户目录形式 C:\Users\<name>（含短名 ADMINI~1）
  text = text.replace(/([A-Za-z]:[\\/])Users[\\/][^\\\/\s"'<>]+/gi, '$1Users/<HOME>');
  // Unix 主目录形式 /home/<name> 或 /Users/<name>
  text = text.replace(/(?:^|[\s"'])\/(?:home|Users)\/[^\\\/\s"'<>]+/g, match =>
    match.startsWith(' ') ? ' /<HOME>' : match.startsWith('"') ? '"<HOME>' : match.startsWith("'") ? "'<HOME>" : '/<HOME>');

  // 密码 / API Key / Token 字段
  text = text.replace(
    /((?:password|passwd|userPassword|ownerPassword|api[_-]?key|apiKeyEncrypted|token|secret)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
    '$1<REDACTED>'
  );
  // OpenAI 风格密钥与 Bearer token
  text = text.replace(/sk-[A-Za-z0-9_-]{16,}/g, '<REDACTED>');
  text = text.replace(/Bearer\s+[A-Za-z0-9._-]{10,}/gi, 'Bearer <REDACTED>');
  return text;
}

export function getLogDir(userDataDir: string): string {
  return path.join(userDataDir, 'logs');
}

function dailyFilename(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `fcd-${y}${m}${d}.log`;
}

/** 清理超过保留天数或非 .log 的旧文件 */
export function rotateLogs(logDir: string, now: Date = new Date()): void {
  if (!fs.existsSync(logDir)) return;
  const cutoff = now.getTime() - KEEP_LOG_DAYS * 24 * 60 * 60 * 1000;
  for (const name of fs.readdirSync(logDir)) {
    const full = path.join(logDir, name);
    if (!/^fcd-\d{8}(-\d+)?\.log$/.test(name)) continue;
    try {
      const stat = fs.statSync(full);
      if (stat.mtimeMs < cutoff) fs.unlinkSync(full);
    } catch {
      // 忽略单个文件清理失败
    }
  }
}

/** 写入一条脱敏日志；超出单文件上限时滚动为 .1.log 并截断旧内容 */
export function appendLog(
  userDataDir: string,
  level: LogLevel,
  message: string,
  now: Date = new Date()
): void {
  const logDir = getLogDir(userDataDir);
  try {
    fs.mkdirSync(logDir, { recursive: true });
    rotateLogs(logDir, now);
    let file = path.join(logDir, dailyFilename(now));
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG_BYTES) {
      const rolled = path.join(logDir, dailyFilename(now).replace(/\.log$/, '-1.log'));
      if (fs.existsSync(rolled)) fs.unlinkSync(rolled);
      fs.renameSync(file, rolled);
    }
    const line = `[${now.toISOString()}] [${level.toUpperCase()}] ${redactSensitive(message)}\n`;
    fs.appendFileSync(file, line, 'utf-8');
    // 极端情况下限制行数
    if (fs.statSync(file).size > MAX_LOG_BYTES) {
      const lines = fs.readFileSync(file, 'utf-8').split('\n').slice(-MAX_LOG_LINES);
      fs.writeFileSync(file, lines.join('\n'), 'utf-8');
    }
  } catch {
    // 日志失败绝不影响主功能
  }
}

export const logger = {
  info: (dir: string, message: string) => appendLog(dir, 'info', message),
  warn: (dir: string, message: string) => appendLog(dir, 'warn', message),
  error: (dir: string, message: string) => appendLog(dir, 'error', message)
};

export interface DiagnosticPackageOptions {
  userDataDir: string;
  version: string;
  workerStatus?: unknown;
  now?: Date;
}

/** 生成脱敏诊断包（.zip）写到指定路径，返回文件路径 */
export async function exportDiagnosticPackage(
  options: DiagnosticPackageOptions,
  zipPath: string
): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const now = options.now || new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;

  const meta = {
    app: 'file-convert-desk',
    version: options.version,
    platform: process.platform,
    arch: process.arch,
    exportedAt: now.toISOString(),
    workerStatus: options.workerStatus ?? null
  };
  zip.file('diagnostics.json', JSON.stringify(meta, null, 2));

  const logDir = getLogDir(options.userDataDir);
  if (fs.existsSync(logDir)) {
    for (const name of fs.readdirSync(logDir).sort()) {
      if (!/^fcd-\d{8}(-\d+)?\.log$/.test(name)) continue;
      const content = fs.readFileSync(path.join(logDir, name), 'utf-8');
      zip.file(`logs/${name}`, redactSensitive(content));
    }
  }
  zip.file('README.txt', 'Diagnostic package (redacted). Home paths, passwords and API keys are removed.\n');
  fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));
  void stamp;
  return zipPath;
}
