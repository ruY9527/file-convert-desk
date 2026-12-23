import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { redactSensitive, appendLog, rotateLogs, exportDiagnosticPackage, KEEP_LOG_DAYS } from '../src/main/logger';
import { stripSecrets, exportBackup, importBackup } from '../src/main/backup-service';
import { getSettingsPath } from '../src/main/settings-store';
import { getPresetsPath } from '../src/main/preset-store';
import { DEFAULT_SETTINGS } from '../src/types';

describe('v2.2 阶段 4：脱敏日志与配置备份', () => {
  test('脱敏函数替换主目录、密码与 API Key', () => {
    const home = os.homedir();
    const sample = `read ${home}\\Documents\\secret.pdf password=SuperSecret123 apiKeyEncrypted="enc-value" token=abc123XYZ sk-abcdefghijklmnopqrstuvwx Bearer mytoken1234567890`;
    const redacted = redactSensitive(sample);
    expect(redacted).not.toContain(home);
    expect(redacted).not.toContain('SuperSecret123');
    expect(redacted).not.toContain('enc-value');
    expect(redacted).not.toContain('sk-abcdefghijklmnopqrstuvwx');
    expect(redacted).not.toContain('mytoken1234567890');
    expect(redacted).toContain('<HOME>');
    expect(redacted).toContain('<REDACTED>');
  });

  test('按天写入日志并滚动清理过期文件', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-log-'));
    try {
      const now = new Date(2026, 11, 23, 10, 0, 0);
      appendLog(tmp, 'error', `failed to open ${os.homedir()}/secret.pdf with password=XYZ`, now);
      const logDir = path.join(tmp, 'logs');
      const files = fs.readdirSync(logDir);
      expect(files).toContain('fcd-20261223.log');
      const content = fs.readFileSync(path.join(logDir, 'fcd-20261223.log'), 'utf-8');
      expect(content).toContain('[ERROR]');
      expect(content).not.toContain('XYZ');
      expect(content).toContain('<REDACTED>');

      // 写入 8 天前的旧日志并执行滚动
      const old = path.join(logDir, 'fcd-20200101.log');
      fs.writeFileSync(old, 'old');
      fs.utimesSync(old, new Date(0), new Date(0));
      rotateLogs(logDir, now);
      expect(fs.existsSync(old)).toBe(false);
      expect(fs.existsSync(path.join(logDir, 'fcd-20261223.log'))).toBe(true);
      expect(KEEP_LOG_DAYS).toBe(7);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('诊断包含元信息与脱敏日志，不含敏感信息', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-diag-'));
    try {
      const now = new Date(2026, 11, 23, 10, 0, 0);
      appendLog(tmp, 'warn', `apiKeyEncrypted=secretKey123 path=${os.homedir()}/a.pdf`, now);
      const zipPath = path.join(tmp, 'diagnostics.zip');
      await exportDiagnosticPackage({ userDataDir: tmp, version: '2.2.0', workerStatus: { concurrency: 2 }, now }, zipPath);
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
      const meta = JSON.parse(await zip.file('diagnostics.json')!.async('string'));
      expect(meta.version).toBe('2.2.0');
      expect(meta.workerStatus.concurrency).toBe(2);
      const log = await zip.file('logs/fcd-20261223.log')!.async('string');
      expect(log).not.toContain('secretKey123');
      expect(log).not.toContain(os.homedir());
      expect(log).toContain('<REDACTED>');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('stripSecrets 递归剔除密钥字段', () => {
    const cleaned = stripSecrets({
      aiConfig: { enabled: true, apiKeyEncrypted: 'SECRET', baseUrl: 'http://localhost:11434/v1' },
      nested: [{ password: 'p', name: 'ok' }]
    });
    expect(cleaned.aiConfig.apiKeyEncrypted).toBeUndefined();
    expect(cleaned.aiConfig.baseUrl).toBe('http://localhost:11434/v1');
    expect(cleaned.nested[0].password).toBeUndefined();
    expect(cleaned.nested[0].name).toBe('ok');
  });

  test('配置备份导出剔除密钥，导入校验 schema 并备份原文件', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-backup-'));
    try {
      const settings = {
        ...DEFAULT_SETTINGS,
        locale: 'en-US',
        aiConfig: { ...DEFAULT_SETTINGS.aiConfig, apiKeyEncrypted: 'TOP_SECRET_KEY' }
      };
      fs.writeFileSync(getSettingsPath(tmp), JSON.stringify(settings, null, 2));
      fs.writeFileSync(getPresetsPath(tmp), JSON.stringify({ schemaVersion: 2, presets: [] }));

      const zipPath = path.join(tmp, 'backup.zip');
      await exportBackup(tmp, zipPath);
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
      const exportedSettings = await zip.file('settings.json')!.async('string');
      expect(exportedSettings).not.toContain('TOP_SECRET_KEY');
      expect(JSON.parse(exportedSettings).locale).toBe('en-US');

      // 修改当前配置后导入备份，应恢复 en-US 且保留 .bak
      fs.writeFileSync(getSettingsPath(tmp), JSON.stringify({ ...DEFAULT_SETTINGS, locale: 'ja-JP' }));
      const res = await importBackup(tmp, fs.readFileSync(zipPath));
      expect(res.ok).toBe(true);
      expect(res.settings?.locale).toBe('en-US');
      expect(fs.existsSync(`${getSettingsPath(tmp)}.bak`)).toBe(true);
      expect(fs.readFileSync(`${getSettingsPath(tmp)}.bak`, 'utf-8')).toContain('ja-JP');

      // 非法 zip 与不兼容 manifest 应被拒绝
      expect((await importBackup(tmp, Buffer.from('not a zip'))).ok).toBe(false);
      const badZip = new JSZip();
      badZip.file('manifest.json', JSON.stringify({ app: 'file-convert-desk', schemaVersion: 999 }));
      expect((await importBackup(tmp, await badZip.generateAsync({ type: 'nodebuffer' }))).ok).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
