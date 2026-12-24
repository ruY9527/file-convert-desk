import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import {
  LOCAL_API_HOST, handleApiRequest, isLoopbackHost, sanitizeJob, verifyBearerToken
} from '../src/main/local-api';
import { OFFLINE_DOC_SECTIONS } from '../src/renderer/config/offline-docs';

/** 启动一个真实本地回环 HTTP 服务，加载 handleApiRequest 路由 */
function startTestServer(deps: {
  token: string;
  submit: (...args: never[]) => string;
  getJob: (id: string) => unknown;
}): Promise<{ base: string; close: () => Promise<void> }> {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      void handleApiRequest(req, res, {
        token: deps.token,
        version: '3.0.0',
        submit: deps.submit as never,
        getJob: deps.getJob
      }).catch(() => { res.writeHead(500); res.end(); });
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
): Promise<{ status: number; json: Record<string, unknown> }> {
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
        try { resolve({ status: res.statusCode || 0, json: JSON.parse(data || '{}') }); }
        catch { reject(new Error('响应不是合法 JSON')); }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('v3.0 阶段 4：本地回环 API 与内置离线手册', () => {
  let tmp: string;
  let sample: string;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-localapi-'));
    sample = path.join(tmp, 'doc.md');
    fs.writeFileSync(sample, '# hi', 'utf-8');
  });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  const TOKEN = 'a'.repeat(64);

  test('硬编码仅绑定 127.0.0.1，isLoopbackHost 拒绝 0.0.0.0 / 公网地址', () => {
    expect(LOCAL_API_HOST).toBe('127.0.0.1');
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
    expect(isLoopbackHost('192.168.1.10')).toBe(false);
    expect(isLoopbackHost('::')).toBe(false);
  });

  test('verifyBearerToken 常量时间校验：正确通过、缺失/错误/长度不等拒绝', () => {
    expect(verifyBearerToken(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(verifyBearerToken(`bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(verifyBearerToken(undefined, TOKEN)).toBe(false);
    expect(verifyBearerToken('Basic abc', TOKEN)).toBe(false);
    expect(verifyBearerToken(`Bearer ${'b'.repeat(64)}`, TOKEN)).toBe(false);
    expect(verifyBearerToken(`Bearer ${TOKEN.slice(0, 10)}`, TOKEN)).toBe(false);
    expect(verifyBearerToken(`Bearer ${TOKEN}`, '')).toBe(false);
  });

  test('health 免鉴权；convert/jobs 无 Token 或错误 Token 一律返回 401', async () => {
    const submitted: unknown[] = [];
    const srv = await startTestServer({
      token: TOKEN,
      submit: ((...args: never[]) => { submitted.push(args); return 'job-test-1'; }) as never,
      getJob: id => id === 'job-test-1' ? { id, status: 'completed', progress: 100, options: { password: 'secret' } } : undefined
    });
    try {
      const health = await request(srv.base, 'GET', '/api/v1/health');
      expect(health.status).toBe(200);
      expect(health.json).toEqual({ ok: true, version: '3.0.0' });

      const noAuth = await request(srv.base, 'POST', '/api/v1/convert', {}, { inputPath: sample, targetFormat: 'pdf' });
      expect(noAuth.status).toBe(401);
      const badAuth = await request(srv.base, 'GET', '/api/v1/jobs/job-test-1', { Authorization: 'Bearer wrong' });
      expect(badAuth.status).toBe(401);

      const created = await request(srv.base, 'POST', '/api/v1/convert',
        { Authorization: `Bearer ${TOKEN}` }, { inputPath: sample, targetFormat: 'pdf' });
      expect(created.status).toBe(202);
      expect(created.json.jobId).toBe('job-test-1');
      expect(submitted).toHaveLength(1);

      const job = await request(srv.base, 'GET', '/api/v1/jobs/job-test-1', { Authorization: `Bearer ${TOKEN}` });
      expect(job.status).toBe(200);
      expect(job.json.status).toBe('completed');
      expect(job.json).not.toHaveProperty('options'); // 脱敏：绝不返回密码

      const badFormat = await request(srv.base, 'POST', '/api/v1/convert',
        { Authorization: `Bearer ${TOKEN}` }, { inputPath: sample, targetFormat: 'exe' });
      expect(badFormat.status).toBe(400);
      const notFound = await request(srv.base, 'GET', '/api/v1/jobs/nope', { Authorization: `Bearer ${TOKEN}` });
      expect(notFound.status).toBe(404);
    } finally {
      await srv.close();
    }
  });

  test('sanitizeJob 剔除 options 等敏感字段', () => {
    expect(sanitizeJob(null)).toBeNull();
    const clean = sanitizeJob({ id: 'j1', status: 'completed', progress: 100, options: { password: 'p' }, outputPath: '/o.pdf' });
    expect(clean).toEqual({ id: 'j1', status: 'completed', progress: 100, outputPath: '/o.pdf' });
  });

  test('离线手册覆盖全部主题且可关键词检索', () => {
    const ids = OFFLINE_DOC_SECTIONS.map(s => s.id);
    expect(ids).toEqual(expect.arrayContaining(['formats', 'ocr', 'cli', 'shortcuts', 'privacy', 'plugins']));
    const hit = OFFLINE_DOC_SECTIONS.filter(s =>
      [s.title, ...s.paragraphs, ...(s.bullets || []), s.code || ''].join('\n').toLowerCase().includes('traineddata'));
    expect(hit.map(s => s.id)).toContain('ocr');
    expect(fs.readFileSync(path.join(process.cwd(), 'src/renderer/components/DocsModal.tsx'), 'utf-8')).toContain('useModalA11y');
  });

  test('主进程默认关闭 API，并在 before-quit 关闭服务', () => {
    const main = fs.readFileSync(path.join(process.cwd(), 'src/main/index.ts'), 'utf-8');
    const api = fs.readFileSync(path.join(process.cwd(), 'src/main/local-api.ts'), 'utf-8');
    expect(main).toContain('loadLocalApiState');
    expect(main).toContain('localApiManager.stop()');
    expect(api).toContain("export const LOCAL_API_HOST = '127.0.0.1'");
    expect(api).toContain('crypto.randomBytes(TOKEN_BYTES)');
    expect(api).toContain('crypto.timingSafeEqual');
    expect(api).toContain('safeStorage.encryptString');
  });
});
