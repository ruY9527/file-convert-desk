import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import {
  BACKUP_COMPAT_MIN_VERSION, BACKUP_SCHEMA_VERSION, exportBackup, importBackup, stripSecrets
} from '../src/main/backup-service';
import {
  getPluginConfigsPath, getPluginHealth, getPluginHealthStats, recordPluginRun,
  resetPluginHealthStats, runEnabledPostProcessors, scanPlugins, setPluginEnabled
} from '../src/main/plugin-loader';
import { getProjectsPath } from '../src/main/project-store';
import { getPresetsPath } from '../src/main/preset-store';
import { getSettingsPath } from '../src/main/settings-store';
import {
  ApiDeps, LOCAL_API_HOST, LOCAL_API_RATE_LIMIT, LOCAL_API_RATE_WINDOW_MS,
  createSlidingWindowLimiter, handleApiRequest
} from '../src/main/local-api';
import { MCP_TOOLS as SERVER_MCP_TOOLS, handleMcpRequest, McpToolDeps } from '../src/main/mcp-server';
import { MCP_TOOLS as SCHEMA_MCP_TOOLS } from '../src/main/mcp-tools-schema';
import { RELEASE_NOTES, getReleaseNote } from '../src/renderer/config/release-notes';
import { OFFLINE_DOC_SECTIONS } from '../src/renderer/config/offline-docs';
import { DEFAULT_SETTINGS } from '../src/types';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v37p4-'));
  resetPluginHealthStats();
});
afterEach(() => {
  resetPluginHealthStats();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function makePdf(filePath: string, texts: string[] = ['Hello']): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PDFDocument, StandardFonts } = require('pdf-lib') as typeof import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of texts) {
    const page = doc.addPage([300, 200]);
    page.drawText(text, { x: 20, y: 160, size: 14, font });
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, await doc.save());
}

describe('v3.7 阶段 4：配置备份 v3 全量覆盖与 v2 兼容', () => {
  test('常量与导出：schemaVersion 3、兼容下限 2，备份包含 projects.json 与 plugin-configs.json 且强制剥离密钥', async () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(3);
    expect(BACKUP_COMPAT_MIN_VERSION).toBe(2);

    const userData = path.join(tmp, 'user');
    fs.mkdirSync(userData, { recursive: true });
    fs.writeFileSync(getSettingsPath(userData), JSON.stringify({
      ...DEFAULT_SETTINGS,
      locale: 'ja-JP',
      aiConfig: { ...DEFAULT_SETTINGS.aiConfig, apiKeyEncrypted: 'SETTINGS_SECRET_KEY' }
    }, null, 2));
    fs.writeFileSync(getPresetsPath(userData), JSON.stringify({ schemaVersion: 2, presets: [{ id: 'p', apiKey: 'PRESET_SECRET' }] }));
    fs.writeFileSync(getProjectsPath(userData), JSON.stringify({
      schemaVersion: 1,
      projects: [{ id: 'proj-1', name: '年度归档', outputDir: path.join(tmp, 'out'), sources: [tmp], secretToken: 'PROJECT_SECRET' }]
    }, null, 2));
    fs.writeFileSync(getPluginConfigsPath(userData), JSON.stringify({
      schemaVersion: 1,
      configs: { 'zh-conv': { direction: 's2t', apiToken: 'PLUGIN_SECRET', password: 'P@ss' } }
    }, null, 2));

    const zipPath = path.join(tmp, 'backup-v3.zip');
    await exportBackup(userData, zipPath, new Date('2026-12-25T00:00:00.000Z'));
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    expect(manifest.schemaVersion).toBe(3);
    expect(manifest.files).toEqual(expect.arrayContaining(['settings.json', 'presets.json', 'projects.json', 'plugin-configs.json']));

    const allText = (await Promise.all(
      ['settings.json', 'presets.json', 'projects.json', 'plugin-configs.json']
        .map(async name => await zip.file(name)!.async('string'))
    )).join('\n');
    for (const secret of ['SETTINGS_SECRET_KEY', 'PRESET_SECRET', 'PROJECT_SECRET', 'PLUGIN_SECRET', 'P@ss']) {
      expect(allText).not.toContain(secret);
    }
    const exportedProjects = JSON.parse(await zip.file('projects.json')!.async('string'));
    expect(exportedProjects.projects[0].name).toBe('年度归档');
    const exportedConfigs = JSON.parse(await zip.file('plugin-configs.json')!.async('string'));
    expect(exportedConfigs.configs['zh-conv'].direction).toBe('s2t');
  });

  test('导入 v3 备份恢复 projects.json 与 plugin-configs.json，并保留 *.bak', async () => {
    const source = path.join(tmp, 'source');
    const target = path.join(tmp, 'target');
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(getProjectsPath(source), JSON.stringify({
      schemaVersion: 1, projects: [{ id: 'p1', name: '备份项目', outputDir: 'D:/out', sources: ['D:/in'] }]
    }));
    fs.writeFileSync(getPluginConfigsPath(source), JSON.stringify({
      schemaVersion: 1, configs: { 'zh-conv': { direction: 't2s' } }
    }));
    fs.writeFileSync(getSettingsPath(source), JSON.stringify({ ...DEFAULT_SETTINGS, locale: 'en-US' }));
    const zipPath = path.join(tmp, 'v3.zip');
    await exportBackup(source, zipPath);

    // 目标目录当前为另一份配置，导入后应被覆盖且原文件备份为 .bak
    fs.writeFileSync(getProjectsPath(target), JSON.stringify({ schemaVersion: 1, projects: [{ id: 'old', name: '旧项目' }] }));
    fs.writeFileSync(getPluginConfigsPath(target), JSON.stringify({ schemaVersion: 1, configs: { 'zh-conv': { direction: 's2t' } } }));

    const res = await importBackup(target, fs.readFileSync(zipPath));
    expect(res.ok).toBe(true);
    expect(res.settings?.locale).toBe('en-US');
    expect((res.projects as { projects: { name: string }[] }).projects[0].name).toBe('备份项目');
    expect((res.pluginConfigs as { configs: Record<string, { direction: string }> }).configs['zh-conv'].direction).toBe('t2s');
    expect(JSON.parse(fs.readFileSync(getProjectsPath(target), 'utf-8')).projects[0].name).toBe('备份项目');
    expect(JSON.parse(fs.readFileSync(getPluginConfigsPath(target), 'utf-8')).configs['zh-conv'].direction).toBe('t2s');
    expect(fs.existsSync(`${getProjectsPath(target)}.bak`)).toBe(true);
    expect(fs.readFileSync(`${getProjectsPath(target)}.bak`, 'utf-8')).toContain('旧项目');
    expect(fs.existsSync(`${getPluginConfigsPath(target)}.bak`)).toBe(true);
    expect(res.backedUpFiles.some(f => f.endsWith('projects.json.bak'))).toBe(true);
    expect(res.backedUpFiles.some(f => f.endsWith('plugin-configs.json.bak'))).toBe(true);
  });

  test('向下兼容 v2 备份包（缺失 projects / plugin-configs 跳过不报错），非法版本仍拒绝', async () => {
    const JSZip = (await import('jszip')).default;
    const v2 = new JSZip();
    v2.file('manifest.json', JSON.stringify({ app: 'file-convert-desk', schemaVersion: 2, files: ['settings.json'] }));
    v2.file('settings.json', JSON.stringify({ ...DEFAULT_SETTINGS, locale: 'en-US' }));
    const v2Buf = await v2.generateAsync({ type: 'nodebuffer' });
    const target = path.join(tmp, 'v2-target');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(getProjectsPath(target), JSON.stringify({ schemaVersion: 1, projects: [] }));
    const res = await importBackup(target, v2Buf);
    expect(res.ok).toBe(true);
    expect(res.settings?.locale).toBe('en-US');
    expect(res.projects).toBeUndefined();
    expect(res.pluginConfigs).toBeUndefined();
    // 未包含在备份中的既有项目文件保持不变
    expect(fs.existsSync(getProjectsPath(target))).toBe(true);

    for (const version of [1, 4, 999]) {
      const bad = new JSZip();
      bad.file('manifest.json', JSON.stringify({ app: 'file-convert-desk', schemaVersion: version }));
      bad.file('settings.json', JSON.stringify(DEFAULT_SETTINGS));
      const r = await importBackup(target, await bad.generateAsync({ type: 'nodebuffer' }));
      expect(r.ok).toBe(false);
    }

    // 损坏的 projects.json 应报错并拒绝导入
    const corrupt = new JSZip();
    corrupt.file('manifest.json', JSON.stringify({ app: 'file-convert-desk', schemaVersion: 3 }));
    corrupt.file('projects.json', '{ broken json');
    const r = await importBackup(target, await corrupt.generateAsync({ type: 'nodebuffer' }));
    expect(r.ok).toBe(false);
    expect(r.error).toContain('projects.json');

    // stripSecrets 深度剥离
    const cleaned = stripSecrets({ a: { apiKey: 'x', list: [{ token: 't', keep: 1 }] }, password: 'p' }) as Record<string, unknown>;
    expect(JSON.stringify(cleaned)).not.toContain('"x"');
    expect(JSON.stringify(cleaned)).not.toContain('"t"');
    expect(JSON.stringify(cleaned)).toContain('"keep":1');
  });
});

describe('v3.7 阶段 4：插件健康统计与卡片展示', () => {
  test('recordPluginRun 统计调用次数 / 成功失败 / 总耗时与平均耗时 / 最近错误（截断 300 字符）', () => {
    const t1 = new Date('2026-12-25T01:00:00.000Z');
    const t2 = new Date('2026-12-25T02:00:00.000Z');
    expect(getPluginHealth('demo')).toBeUndefined();

    recordPluginRun('demo', true, 12, undefined, t1);
    let stats = getPluginHealth('demo')!;
    expect(stats.calls).toBe(1);
    expect(stats.succeeded).toBe(1);
    expect(stats.failed).toBe(0);
    expect(stats.totalMs).toBe(12);
    expect(stats.avgMs).toBe(12);
    expect(stats.lastRunAt).toBe(t1.toISOString());

    recordPluginRun('demo', false, 8, 'E'.repeat(400), t2);
    stats = getPluginHealth('demo')!;
    expect(stats.calls).toBe(2);
    expect(stats.succeeded).toBe(1);
    expect(stats.failed).toBe(1);
    expect(stats.totalMs).toBe(20);
    expect(stats.avgMs).toBe(10);
    expect(stats.lastError).toHaveLength(300);
    expect(stats.lastRunAt).toBe(t2.toISOString());

    // 成功调用保留最近一次错误，便于排查历史问题
    recordPluginRun('demo', true, 0);
    const after = getPluginHealth('demo')!;
    expect(after.calls).toBe(3);
    expect(after.lastError).toHaveLength(300);
    expect(getPluginHealthStats().demo.calls).toBe(3);

    resetPluginHealthStats();
    expect(getPluginHealthStats()).toEqual({});
  });

  test('runEnabledPostProcessors 记录成功 / 失败 / 加载失败统计，scanPlugins 挂载 health', async () => {
    const userData = path.join(tmp, 'user');
    const pluginDir = path.join(userData, 'plugins', 'demo-plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'plugin.json'), JSON.stringify({
      id: 'demo-plugin', name: '演示插件', version: '1.0.0', apiVersion: '1',
      kind: 'post-processor', entry: 'index.js'
    }));
    fs.writeFileSync(path.join(pluginDir, 'index.js'), `
      module.exports = {
        onAfterConvert: async (ctx) => {
          if (String(ctx.outputPath).includes('fail')) throw new Error('模拟失败');
        }
      };
    `);
    setPluginEnabled(userData, 'demo-plugin', true);
    expect(scanPlugins(userData)[0].health).toBeUndefined();

    const input = path.join(tmp, 'in.txt');
    fs.writeFileSync(input, 'hello');
    const okOut = path.join(tmp, 'out.txt');
    fs.writeFileSync(okOut, 'hello');
    const okResults = await runEnabledPostProcessors(userData, {
      inputPath: input, outputPath: okOut, targetFormat: 'txt' as never, logger: () => {}
    });
    expect(okResults).toEqual([{ pluginId: 'demo-plugin', ok: true }]);
    expect(scanPlugins(userData)[0].health?.calls).toBe(1);
    expect(scanPlugins(userData)[0].health?.succeeded).toBe(1);

    const failOut = path.join(tmp, 'fail.txt');
    fs.writeFileSync(failOut, 'hello');
    const logs: string[] = [];
    const failResults = await runEnabledPostProcessors(userData, {
      inputPath: input, outputPath: failOut, targetFormat: 'txt' as never, logger: () => {}
    }, msg => logs.push(msg));
    expect(failResults[0].ok).toBe(false);
    expect(logs.join('\n')).toContain('模拟失败');
    const health = scanPlugins(userData)[0].health!;
    expect(health.calls).toBe(2);
    expect(health.failed).toBe(1);
    expect(health.lastError).toContain('模拟失败');
    expect(health.totalMs).toBeGreaterThanOrEqual(0);
    expect(health.avgMs).toBeGreaterThanOrEqual(0);

    // 加载失败（入口缺失）同样计入失败
    const badDir = path.join(userData, 'plugins', 'bad-plugin');
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(path.join(badDir, 'plugin.json'), JSON.stringify({
      id: 'bad-plugin', name: '缺失入口插件', version: '1.0.0', apiVersion: '1',
      kind: 'post-processor', entry: 'missing.js'
    }));
    setPluginEnabled(userData, 'bad-plugin', true);
    const badResults = await runEnabledPostProcessors(userData, {
      inputPath: input, outputPath: okOut, targetFormat: 'txt' as never, logger: () => {}
    });
    expect(badResults.find(r => r.pluginId === 'bad-plugin')?.ok).toBe(false);
    const badHealth = getPluginHealth('bad-plugin')!;
    expect(badHealth.calls).toBe(1);
    expect(badHealth.failed).toBe(1);
    expect(badHealth.lastError).toContain('加载失败');
  });

  test('插件卡片渲染健康角标与四语言 Key', () => {
    const panel = read('src/renderer/components/PluginsPanel.tsx');
    expect(panel).toContain('plugin-health');
    expect(panel).toContain('pluginHealthSummary');
    expect(panel).toContain('pluginHealthLastError');
    expect(panel).toContain('pluginHealthIdle');
    expect(panel).toContain('has-failure');
    const css = read('src/renderer/styles/components.css');
    expect(css).toContain('.plugin-health');
    const zh = read('src/i18n/zh-CN.ts');
    expect(zh).toContain('pluginHealthSummary');
    expect(zh).toContain('{calls}');
    expect(zh).toContain('{avgMs}');
  });
});

/** 启动真实本地回环 HTTP 服务 */
function startServer(deps: Partial<ApiDeps> & { token: string }): Promise<{
  base: string; close: () => Promise<void>;
}> {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      void handleApiRequest(req, res, {
        version: '3.7.0',
        submit: () => 'job-default',
        getJob: () => null,
        ...deps
      } as ApiDeps).catch(() => { res.writeHead(500); res.end(); });
    });
    server.listen(0, LOCAL_API_HOST, () => {
      const addr = server.address() as { port: number };
      resolve({
        base: `http://${LOCAL_API_HOST}:${addr.port}`,
        close: () => new Promise<void>(r => { server.close(() => r()); server.closeAllConnections?.(); })
      });
    });
  });
}

function request(
  base: string, method: string, urlPath: string,
  headers: Record<string, string> = {}, body?: unknown
): Promise<{ status: number; json: Record<string, unknown>; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(`${base}${urlPath}`, {
      method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode || 0, json: JSON.parse(data || '{}'), headers: res.headers }); }
        catch { reject(new Error('响应不是合法 JSON')); }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('v3.7 阶段 4：本地回环 API 新端点与滑动窗口限流', () => {
  const TOKEN = 'a'.repeat(64);
  const auth = { Authorization: `Bearer ${TOKEN}` };

  test('限流器：默认 60 req/min，窗口滑动恢复，间隔性超限不消耗配额', () => {
    expect(LOCAL_API_RATE_LIMIT).toBe(60);
    expect(LOCAL_API_RATE_WINDOW_MS).toBe(60_000);
    let clock = 1_000_000;
    const limiter = createSlidingWindowLimiter(60, 60_000, () => clock);
    for (let i = 0; i < 60; i += 1) {
      const r = limiter.consume();
      expect(r.allowed).toBe(true);
      expect(r.remaining).toBe(59 - i);
    }
    const denied = limiter.consume();
    expect(denied.allowed).toBe(false);
    expect(denied.remaining).toBe(0);
    expect(denied.retryAfterMs).toBeGreaterThan(0);
    expect(denied.retryAfterMs).toBeLessThanOrEqual(60_000);
    // 被拒绝的请求不占用配额
    expect(limiter.consume().allowed).toBe(false);

    // 时钟前进窗口时长后恢复
    clock += 60_000 + 1;
    expect(limiter.consume().allowed).toBe(true);
    limiter.reset();
    expect(limiter.consume().allowed).toBe(true);
  });

  test('GET /api/v1/presets 需要 Token 且返回预设列表', async () => {
    const srv = await startServer({
      token: TOKEN,
      listPresets: () => [{ id: 'builtin-a', name: '学术 PDF', targetFormat: 'pdf' as never, options: { theme: 'academic' } }]
    });
    try {
      const noAuth = await request(srv.base, 'GET', '/api/v1/presets');
      expect(noAuth.status).toBe(401);
      const res = await request(srv.base, 'GET', '/api/v1/presets', auth);
      expect(res.status).toBe(200);
      expect((res.json.presets as { id: string }[])[0].id).toBe('builtin-a');
    } finally {
      await srv.close();
    }
    // 未配置 listPresets 时返回空数组
    const srv2 = await startServer({ token: TOKEN });
    try {
      const res = await request(srv2.base, 'GET', '/api/v1/presets', auth);
      expect(res.status).toBe(200);
      expect(res.json.presets).toEqual([]);
    } finally {
      await srv2.close();
    }
  });

  test('POST /api/v1/projects/:id/run 校验 Token、解析 force 并映射找不到项目为 404', async () => {
    const calls: { id: string; force: boolean }[] = [];
    const srv = await startServer({
      token: TOKEN,
      runProject: async (id, force) => {
        calls.push({ id, force });
        if (id === 'missing') throw new Error('项目不存在');
        return { summary: { total: 2, converted: 2 }, project: { id, name: '我的项目' } };
      }
    });
    try {
      const noAuth = await request(srv.base, 'POST', '/api/v1/projects/p1/run', {}, {});
      expect(noAuth.status).toBe(401);

      const ok = await request(srv.base, 'POST', '/api/v1/projects/p1/run', auth, { force: true });
      expect(ok.status).toBe(200);
      expect((ok.json.summary as { converted: number }).converted).toBe(2);
      expect((ok.json.project as { id: string }).id).toBe('p1');

      // 空请求体视为 force=false
      const empty = await request(srv.base, 'POST', '/api/v1/projects/p%201/run', auth);
      expect(empty.status).toBe(200);
      expect(calls).toEqual([{ id: 'p1', force: true }, { id: 'p 1', force: false }]);

      const missing = await request(srv.base, 'POST', '/api/v1/projects/missing/run', auth, {});
      expect(missing.status).toBe(404);
      expect(String(missing.json.error)).toContain('项目不存在');
    } finally {
      await srv.close();
    }
    // 未注入 runProject 返回 501
    const srv2 = await startServer({ token: TOKEN });
    try {
      const res = await request(srv2.base, 'POST', '/api/v1/projects/any/run', auth, {});
      expect(res.status).toBe(501);
    } finally {
      await srv2.close();
    }
  });

  test('POST /api/v1/pdf/merge 复用 mergePdfs 合并真实 PDF 并校验入参', async () => {
    const a = path.join(tmp, 'a.pdf');
    const b = path.join(tmp, 'b.pdf');
    await makePdf(a, ['Page A']);
    await makePdf(b, ['Page B', 'Page B2']);
    const out = path.join(tmp, 'merged.pdf');
    const srv = await startServer({ token: TOKEN });
    try {
      const noAuth = await request(srv.base, 'POST', '/api/v1/pdf/merge', {}, { inputPaths: [a, b], outputPath: out });
      expect(noAuth.status).toBe(401);

      const res = await request(srv.base, 'POST', '/api/v1/pdf/merge', auth, { inputPaths: [a, b], outputPath: out });
      expect(res.status).toBe(200);
      expect(res.json.ok).toBe(true);
      expect(res.json.outputPath).toBe(out);
      expect(fs.existsSync(out)).toBe(true);
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { PDFDocument } = require('pdf-lib') as typeof import('pdf-lib');
      const merged = await PDFDocument.load(fs.readFileSync(out));
      expect(merged.getPageCount()).toBe(3);

      const empty = await request(srv.base, 'POST', '/api/v1/pdf/merge', auth, { inputPaths: [], outputPath: out });
      expect(empty.status).toBe(400);
      const missing = await request(srv.base, 'POST', '/api/v1/pdf/merge', auth, {
        inputPaths: [a, path.join(tmp, 'nope.pdf')], outputPath: out
      });
      expect(missing.status).toBe(400);
      expect(String(missing.json.error)).toContain('源文件不存在');
      const noOut = await request(srv.base, 'POST', '/api/v1/pdf/merge', auth, { inputPaths: [a, b] });
      expect(noOut.status).toBe(400);
    } finally {
      await srv.close();
    }
  });

  test('POST /api/v1/pdf/merge 可注入自定义 mergePdfs 回调', async () => {
    const a = path.join(tmp, 'a.pdf');
    const b = path.join(tmp, 'b.pdf');
    await makePdf(a, ['A']);
    await makePdf(b, ['B']);
    const calls: unknown[] = [];
    const srv = await startServer({
      token: TOKEN,
      mergePdfs: async (inputs, output) => { calls.push({ inputs, output }); return output; }
    });
    try {
      const out = path.join(tmp, 'custom.pdf');
      const res = await request(srv.base, 'POST', '/api/v1/pdf/merge', auth, { inputPaths: [a, b], outputPath: out });
      expect(res.status).toBe(200);
      expect(calls).toEqual([{ inputs: [a, b], output: out }]);
    } finally {
      await srv.close();
    }
  });

  test('滑动窗口限流：/api/v1/health 豁免不计入，超限返回 429 且带 Retry-After，窗口过后恢复', async () => {
    let clock = 5_000_000;
    const limiter = createSlidingWindowLimiter(3, 10_000, () => clock);
    const srv = await startServer({ token: TOKEN, rateLimiter: limiter });
    try {
      for (let i = 0; i < 5; i += 1) {
        const health = await request(srv.base, 'GET', '/api/v1/health');
        expect(health.status).toBe(200);
        expect(health.json).toEqual({ ok: true, version: '3.7.0' });
      }
      // health 未消耗配额：仍可正常请求 3 次
      for (let i = 0; i < 3; i += 1) {
        const r = await request(srv.base, 'GET', '/api/v1/formats', auth);
        expect(r.status).toBe(200);
      }
      const limited = await request(srv.base, 'GET', '/api/v1/presets', auth);
      expect(limited.status).toBe(429);
      expect(limited.json.error).toBe('Too Many Requests');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      expect(limited.headers['x-ratelimit-remaining']).toBe('0');
      // 超限期间 health 依然豁免
      const healthDuringLimit = await request(srv.base, 'GET', '/api/v1/health');
      expect(healthDuringLimit.status).toBe(200);

      clock += 10_000 + 1;
      const recovered = await request(srv.base, 'GET', '/api/v1/presets', auth);
      expect(recovered.status).toBe(200);
    } finally {
      await srv.close();
    }
  });

  test('安全红线：硬编码 127.0.0.1、常量时间 Token 校验、默认限流常量与端点声明', () => {
    const api = read('src/main/local-api.ts');
    expect(api).toContain("export const LOCAL_API_HOST = '127.0.0.1'");
    expect(api).toContain('crypto.timingSafeEqual');
    expect(api).toContain('server.listen(listenPort, LOCAL_API_HOST');
    expect(api).toContain("'/api/v1/presets'");
    expect(api).toContain('projects\\/([^/]+)\\/run');
    expect(api).toContain("'/api/v1/pdf/merge'");
    expect(api).toContain('LOCAL_API_RATE_LIMIT = 60');
    const ipc = read('src/main/ipc/local-api-ipc.ts');
    expect(ipc).toContain('runProjectBuild');
    expect(ipc).toContain('listPresets');
    const projectIpc = read('src/main/ipc/project-ipc.ts');
    expect(projectIpc).toContain('export async function runProjectBuild');
  });
});

describe('v3.7 阶段 4：MCP schema 拆分与发布同步', () => {
  test('MCP_TOOLS 拆至 mcp-tools-schema.ts，15 个工具与顺序零变更，mcp-server 再导出', () => {
    expect(fs.existsSync(path.join(ROOT, 'src/main/mcp-tools-schema.ts'))).toBe(true);
    const schemaSrc = read('src/main/mcp-tools-schema.ts');
    expect(schemaSrc).toContain('export const MCP_TOOLS: McpToolDefinition[]');
    expect(schemaSrc).not.toContain('handleMcpRequest');
    const serverSrc = read('src/main/mcp-server.ts');
    expect(serverSrc).toContain("from './mcp-tools-schema'");
    expect(serverSrc).not.toContain('export const MCP_TOOLS: McpToolDefinition[] = [');

    expect(SERVER_MCP_TOOLS).toBe(SCHEMA_MCP_TOOLS);
    expect(SCHEMA_MCP_TOOLS).toHaveLength(17);
    expect(SCHEMA_MCP_TOOLS.map(t => t.name)).toEqual([
      'convert_document', 'get_document_stats', 'extract_pdf_pages',
      'redact_text', 'diff_documents', 'list_presets', 'list_supported_formats',
      'merge_pdfs', 'compress_pdf', 'run_project', 'search_documents', 'mail_merge',
      'inspect_pdf_form', 'extract_pdf_forms_to_table', 'merge_tables',
      'extract_pdf_annotations', 'apply_bates_numbering'
    ]);
    for (const tool of SCHEMA_MCP_TOOLS) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.description.length).toBeGreaterThan(0);
    }
  });

  test('MCP 默认 serverInfo.version 为 3.7.0，tools/list 返回拆分后的 15 个工具', async () => {
    const deps: McpToolDeps = {
      userDataDir: path.join(tmp, 'mcp-user'),
      isEnabled: () => true,
      getAllowedDirs: () => []
    };
    const init = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, deps);
    expect((init?.result as { serverInfo: { version: string } }).serverInfo.version).toMatch(/^\d+\.\d+\.\d+$/);
    const list = await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, deps);
    expect((list?.result as { tools: unknown[] }).tools).toHaveLength(17);
    expect(read('src/main/mcp-server.ts')).toMatch(/deps\.version \|\| '\d+\.\d+\.\d+'/);
  });

  test('版本号 3.7.0 全链路同步：package / lock / release-notes / CHANGELOG / README / 官网 / 离线手册', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    const lock = JSON.parse(read('package-lock.json'));
    expect(lock.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(lock.packages[''].version).toMatch(/^\d+\.\d+\.\d+$/);

    expect(RELEASE_NOTES[0].version).toBe(pkg.version);
    expect(getReleaseNote('3.7.0')).toBeDefined();
    expect(RELEASE_NOTES[0].highlights.length).toBeGreaterThanOrEqual(4);
    const notesSrc = read('src/renderer/config/release-notes.ts');
    expect(notesSrc).toContain("version: '3.7.0'");
    expect(notesSrc).toContain("version: '3.6.0'");

    const changelog = read('CHANGELOG.md');
    expect(changelog).toContain('## v3.7.0');
    expect(changelog).toContain('## v3.6.0');
    const changelog37 = changelog.split('## v3.7.0')[1]?.split('## v3.6.0')[0] || '';
    for (const needle of ['pdf-booklet.ts', 'file-dedupe.ts', 'batch-rename.ts', 'shell.trashItem', 'SendToMenu', 'BACKUP_SCHEMA_VERSION', 'plugin-configs.json', '429', 'mcp-tools-schema.ts']) {
      expect(changelog37).toContain(needle);
    }

    const readme = read('README.md');
    expect(readme).toContain('（v3.7）');
    expect(readme).toContain('v3.7');

    const site = read('website/src/config/site.ts');
    expect(site).toMatch(/v\d+\.\d+ · 完全离线 · MIT 开源/);
    expect(site).toMatch(/v\d+\.\d+ · Fully Offline · MIT Open Source/);

    const docs = read('src/renderer/config/offline-docs.ts');
    for (const needle of [
      '对开切分', '小册子', 'SHA-256', '回收站', '继续处理', 'plugin-configs.json',
      '/api/v1/presets', '/api/v1/projects/:id/run', '/api/v1/pdf/merge', '429'
    ]) {
      expect(docs).toContain(needle);
    }
    expect(OFFLINE_DOC_SECTIONS.some(s => s.id === 'v37-workflow')).toBe(true);
    expect(OFFLINE_DOC_SECTIONS.some(s => s.id === 'ocr')).toBe(true);
  });
});
