import * as fs from 'fs';
import * as path from 'path';
import { resolveSafeExternalUrl } from '../src/main/nav-guard';
import { redactSensitive } from '../src/main/logger';
import { stripSecrets } from '../src/main/backup-service';

const root = path.join(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf-8');

describe('v2.9 阶段 2：Electron 安全基线加固', () => {
  test('所有 BrowserWindow 均启用 contextIsolation 与 nodeIntegration:false，隐藏渲染窗额外 sandbox', () => {
    const windows = [
      'src/main/index.ts',
      'src/main/mini-window.ts',
      'src/main/mermaid-renderer.ts',
      'src/main/pdf-renderer.ts',
      'src/main/watermark-renderer.ts'
    ];
    for (const file of windows) {
      const src = read(file);
      expect(src).toContain('contextIsolation: true');
      expect(src).toContain('nodeIntegration: false');
    }
    for (const hidden of ['src/main/mermaid-renderer.ts', 'src/main/pdf-renderer.ts', 'src/main/watermark-renderer.ts']) {
      expect(read(hidden)).toContain('sandbox: true');
      expect(read(hidden)).toContain('webSecurity: true');
    }
    for (const hidden of ['src/main/pdf-renderer.ts', 'src/main/watermark-renderer.ts']) {
      expect(read(hidden)).toContain('javascript: false');
    }
    expect(read('src/main/index.ts')).toContain('sandbox: true');
    expect(read('src/main/mini-window.ts')).toContain('sandbox: true');
  });

  test('主窗口注册 will-navigate 与 setWindowOpenHandler，且仅经协议校验后 openExternal', () => {
    const main = read('src/main/index.ts');
    expect(main).toContain('installWindowNavGuards');
    const guard = read('src/main/nav-guard.ts');
    expect(guard).toContain("on('will-navigate'");
    expect(guard).toContain('setWindowOpenHandler');
    expect(guard).toContain('shell.openExternal');
    expect(guard).toContain('resolveSafeExternalUrl');
    expect(guard).toContain("url.protocol !== 'http:' && url.protocol !== 'https:'");
  });

  test('resolveSafeExternalUrl 仅放行合法 http/https，拒绝危险协议与内嵌凭据', () => {
    expect(resolveSafeExternalUrl('https://example.com/docs?a=1')).toBe('https://example.com/docs?a=1');
    expect(resolveSafeExternalUrl('http://example.org')).toBe('http://example.org/');
    expect(resolveSafeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(resolveSafeExternalUrl('file:///etc/passwd')).toBeNull();
    expect(resolveSafeExternalUrl('data:text/html,<script>')).toBeNull();
    expect(resolveSafeExternalUrl('https://user:pass@example.com')).toBeNull();
    expect(resolveSafeExternalUrl('')).toBeNull();
    expect(resolveSafeExternalUrl('not a url')).toBeNull();
  });

  test('index.html 含有效 CSP，且放行 Vite HMR 与本地 worker/data 资源', () => {
    const html = read('src/renderer/index.html');
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("default-src 'self'");
    expect(html).toContain("object-src 'none'");
    expect(html).toContain("base-uri 'self'");
    expect(html).toContain('img-src \'self\' data: blob:');
    expect(html).toContain("style-src 'self' 'unsafe-inline'");
    expect(html).toContain('ws://localhost:5173');
    expect(html).toContain("worker-src 'self' blob:");
  });

  test('关键 IPC 入参校验已注入', () => {
    const convert = read('src/main/ipc/convert-ipc.ts');
    expect(convert).toContain('assertNonEmptyString(inputPath');
    expect(convert).toContain('assertEnum(format');
    expect(convert).toContain('assertNonEmptyString(rawUrl');
    const pdf = read('src/main/ipc/pdf-ipc.ts');
    expect(pdf).toContain('assertEnum(perSheet');
    expect(pdf).toContain('assertEnum(preset');
  });

  test('PDF 密码与 AI API Key 绝不写入日志、历史、诊断包或配置备份', () => {
    // 日志脱敏
    const redacted = redactSensitive('apiKey=sk-abcdefghijklmnopqrstuvwxyz password=mysecret123');
    expect(redacted).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    expect(redacted).not.toContain('mysecret123');
    expect(redacted).toContain('<REDACTED>');
    // 配置备份剥离密钥
    const stripped = stripSecrets({ aiConfig: { apiKeyEncrypted: 'ENC', baseUrl: 'http://localhost' }, pdfPassword: 'p' });
    expect(stripped).toEqual({ aiConfig: { baseUrl: 'http://localhost' } });
    // 历史记录结构不含密码/密钥字段
    expect(read('src/main/history-store.ts')).not.toMatch(/password|apiKey/i);
    // 主进程日志调用仅出现在启动/钩子/热文件夹错误，不含密钥变量
    const allMain = ['src/main/index.ts', 'src/main/ipc/automation-ipc.ts']
      .map(read).join('\n');
    expect(allMain).not.toMatch(/logger\.(info|warn|error)\([^)]*(apiKey|decryptApiKey|password)/i);
  });

  test('隐藏窗口、临时目录、Worker、FSWatcher 与定时器在退出路径统一释放', () => {
    for (const hidden of ['src/main/mermaid-renderer.ts', 'src/main/pdf-renderer.ts', 'src/main/watermark-renderer.ts']) {
      expect(read(hidden)).toContain('finally');
      expect(read(hidden)).toContain('win.destroy()');
    }
    const main = read('src/main/index.ts');
    expect(main).toContain('watchManager.stopAll()');
    expect(main).toContain('scheduler.stop()');
    expect(main).toContain('jobQueue.shutdown()');
    expect(main).toContain('cleanupAllZipTempDirs()');
    expect(main).toContain('miniWindow.dispose()');
    expect(read('src/main/ipc/convert-ipc.ts')).toContain('fs.unlinkSync(tempHtml)');
  });
});
