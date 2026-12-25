import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import type * as http from 'http';
import { runCli } from '../src/cli/index';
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

describe('v4.5 Phase 1: CLI --fix-dir & Local API /api/v1/preflight/fix', () => {
  const token = 'v45-test-token-123';
  let tmpDir: string;
  let fixDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v45-p1-'));
    fixDir = path.join(tmpDir, 'fixed');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('fcd preflight --fix-dir 输出独立安全修复副本且不修改原文件', async () => {
    const csv = path.join(tmpDir, 'risk.csv');
    const orig = 'a,b\n1,=CMD|calc\n';
    fs.writeFileSync(csv, orig, 'utf-8');

    const res = await runCli(['preflight', csv, '--fix-dir', fixDir, '--json'], { userDataDir: tmpDir });
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.fix.fixedFiles).toHaveLength(1);
    expect(fs.readFileSync(parsed.fix.fixedFiles[0], 'utf-8')).toContain("'=CMD|calc");
    expect(fs.readFileSync(csv, 'utf-8')).toBe(orig);
  });

  test('POST /api/v1/preflight/fix 校验 Bearer Token 并生成安全修复副本', async () => {
    const denied = mockRes();
    await handleApiRequest(mockReq('POST', '/api/v1/preflight/fix', undefined, { inputPaths: [], outputDir: fixDir }), denied.res, {
      token, version: '4.5.0', submit: () => 'j', getJob: () => null
    });
    expect(denied.getStatus()).toBe(401);

    const csv = path.join(tmpDir, 'api.csv');
    fs.writeFileSync(csv, 'x,y\n1,+1+1\n', 'utf-8');
    const ok = mockRes();
    await handleApiRequest(mockReq('POST', '/api/v1/preflight/fix', token, { inputPaths: [csv], outputDir: fixDir }), ok.res, {
      token, version: '4.5.0', submit: () => 'j', getJob: () => null
    });
    expect(ok.getStatus()).toBe(200);
    expect(ok.getJson().fixedFiles).toHaveLength(1);
  });
});
