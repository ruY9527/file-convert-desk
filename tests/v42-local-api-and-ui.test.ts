import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import type * as http from 'http';
import { handleApiRequest } from '../src/main/local-api';

function mockReq(method: string, url: string, token?: string, body?: unknown): http.IncomingMessage {
  const payload = body !== undefined ? JSON.stringify(body) : '';
  const stream = Readable.from(payload ? [Buffer.from(payload, 'utf-8')] : []) as unknown as http.IncomingMessage;
  stream.method = method;
  stream.url = url;
  stream.headers = token ? { authorization: `Bearer ${token}`, 'content-type': 'application/json' } : {};
  return stream;
}

function mockRes() {
  let status = 0;
  let raw = '';
  const res = {
    writeHead(code: number) { status = code; return res; },
    setHeader() { /* noop */ },
    end(chunk?: string | Buffer) { if (chunk) raw += chunk.toString(); }
  } as unknown as http.ServerResponse;
  return { res, getStatus: () => status, getJson: () => JSON.parse(raw || '{}') };
}

describe('v4.2 Local API: workflows & preflight routes', () => {
  const token = 'test-secret-token-123456';
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v42-api-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('未授权访问 /api/v1/workflows 与 /api/v1/preflight 返回 401', async () => {
    const r1 = mockRes();
    await handleApiRequest(mockReq('GET', '/api/v1/workflows'), r1.res, {
      token, version: '4.2.0', submit: () => 'j1', getJob: () => null
    });
    expect(r1.getStatus()).toBe(401);

    const r2 = mockRes();
    await handleApiRequest(mockReq('POST', '/api/v1/preflight', undefined, { inputPaths: [] }), r2.res, {
      token, version: '4.2.0', submit: () => 'j1', getJob: () => null
    });
    expect(r2.getStatus()).toBe(401);
  });

  test('GET /api/v1/workflows、POST /api/v1/workflows/:id/run、POST /api/v1/preflight 正常工作', async () => {
    const listRes = mockRes();
    await handleApiRequest(mockReq('GET', '/api/v1/workflows', token), listRes.res, {
      token,
      version: '4.2.0',
      submit: () => 'j1',
      getJob: () => null,
      listWorkflows: () => [{ id: 'wf-1', name: '法务管道' }]
    });
    expect(listRes.getStatus()).toBe(200);
    expect(listRes.getJson().workflows).toHaveLength(1);

    const runRes = mockRes();
    await handleApiRequest(
      mockReq('POST', '/api/v1/workflows/wf-1/run', token, { inputPaths: ['/a.md'], outputDir: '/out' }),
      runRes.res,
      {
        token,
        version: '4.2.0',
        submit: () => 'j1',
        getJob: () => null,
        runWorkflow: async (id, inputs, outDir) => ({ ok: true, id, count: inputs.length, outDir })
      }
    );
    expect(runRes.getStatus()).toBe(200);
    expect(runRes.getJson()).toEqual({ ok: true, id: 'wf-1', count: 1, outDir: '/out' });

    const sampleFile = path.join(tmpDir, 'leak.txt');
    fs.writeFileSync(sampleFile, '手机：13800138000\n', 'utf-8');
    const preflightRes = mockRes();
    await handleApiRequest(
      mockReq('POST', '/api/v1/preflight', token, { inputPaths: [sampleFile] }),
      preflightRes.res,
      { token, version: '4.2.0', submit: () => 'j1', getJob: () => null }
    );
    expect(preflightRes.getStatus()).toBe(200);
    expect(preflightRes.getJson().highCount).toBeGreaterThan(0);
  });
});
