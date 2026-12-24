/**
 * v3.0 阶段 4：可选本地回环 API（Node 内置 http，零新增依赖）。
 * 安全红线：
 * - 默认完全关闭（零监听端口）；
 * - 强制硬编码仅监听 127.0.0.1，严禁 0.0.0.0 / 公网暴露；
 * - 32 字节随机 Bearer Token，经 safeStorage 加密存储，timingSafeEqual 常量时间校验；
 * - before-quit 彻底关闭服务，不留后台进程。
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { safeStorage } from 'electron';
import { FileFormat } from '../types';
import { createAdapterRegistry, getCapabilityTable, getOutputFormats } from '../converter/adapters';
import { JobQueue } from './job-queue';
import { assertEnum, assertNonEmptyString } from './ipc/validate';

/** 硬编码回环地址，绝不从配置或环境变量读取 */
export const LOCAL_API_HOST = '127.0.0.1';
export const LOCAL_API_STATE_FILE = 'local-api-state.json';
const TOKEN_BYTES = 32;
/** 单一事实来源：动态目标格式，与 CLI / MCP 完全对齐（覆盖全部扩展格式） */
export function dynamicTargetFormats(): FileFormat[] {
  return getOutputFormats(createAdapterRegistry());
}

export interface LocalApiState {
  enabled: boolean;
  port: number;
  tokenEncrypted?: string;
}

export interface LocalApiStatus {
  enabled: boolean;
  port: number;
  url?: string;
  token?: string;
  encryptionAvailable: boolean;
  error?: string;
}

export interface ApiDeps {
  token: string;
  version: string;
  submit: (inputPath: string, targetFormat: FileFormat, presetId?: string, outputDir?: string) => string;
  getJob: (jobId: string) => unknown;
}

/** 常量时间校验 Authorization: Bearer <token>，长度不等亦消耗等量时间 */
export function verifyBearerToken(header: string | undefined, expected: string): boolean {
  if (typeof header !== 'string' || typeof expected !== 'string' || !expected) return false;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  const actualBuf = Buffer.from(match[1], 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    crypto.timingSafeEqual(expectedBuf, expectedBuf);
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/** 校验仅绑定回环地址（供单元测试与启动自检） */
export function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1';
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

function readJsonBody(req: http.IncomingMessage, maxBytes = 64 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** 脱敏任务状态：绝不返回 options（可能含 PDF 密码等敏感字段） */
export function sanitizeJob(job: unknown): Record<string, unknown> | null {
  if (!job || typeof job !== 'object') return null;
  const src = job as Record<string, unknown>;
  return {
    id: src.id,
    status: src.status,
    progress: src.progress,
    message: src.message,
    outputPath: src.outputPath,
    error: src.error,
    createdAt: src.createdAt,
    startedAt: src.startedAt,
    finishedAt: src.finishedAt
  };
}

/** 纯路由处理：除 /api/v1/health 外一律校验 Bearer Token，失败返回 401 */
export async function handleApiRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  deps: ApiDeps
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const urlPath = (req.url || '').split('?')[0];

  if (method === 'GET' && urlPath === '/api/v1/health') {
    sendJson(res, 200, { ok: true, version: deps.version });
    return;
  }

  if (!verifyBearerToken(req.headers.authorization, deps.token)) {
    sendJson(res, 401, { error: 'Unauthorized' });
    return;
  }

  if (method === 'GET' && urlPath === '/api/v1/formats') {
    sendJson(res, 200, {
      outputFormats: dynamicTargetFormats(),
      capabilityTable: getCapabilityTable(createAdapterRegistry())
    });
    return;
  }

  if (method === 'POST' && urlPath === '/api/v1/convert') {
    try {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (!body || typeof body !== 'object') throw new Error('请求体格式无效');
      const inputPath = assertNonEmptyString(body.inputPath, 'inputPath');
      if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) {
        throw new Error('源文件不存在');
      }
      const targetFormat = assertEnum(body.targetFormat, dynamicTargetFormats(), 'targetFormat');
      const presetId = typeof body.presetId === 'string' ? body.presetId : undefined;
      const outputDir = typeof body.outputDir === 'string' ? body.outputDir : undefined;
      const jobId = deps.submit(inputPath, targetFormat, presetId, outputDir);
      sendJson(res, 202, { jobId });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(res, 400, { error: message });
    }
    return;
  }

  const jobMatch = /^\/api\/v1\/jobs\/([^/]+)$/.exec(urlPath);
  if (method === 'GET' && jobMatch) {
    const job = sanitizeJob(deps.getJob(decodeURIComponent(jobMatch[1])));
    if (!job) {
      sendJson(res, 404, { error: 'Job not found' });
      return;
    }
    sendJson(res, 200, job);
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}

function getStatePath(userDataDir: string): string {
  return path.join(userDataDir, LOCAL_API_STATE_FILE);
}

export function loadLocalApiState(userDataDir: string): LocalApiState {
  try {
    const file = getStatePath(userDataDir);
    if (!fs.existsSync(file)) return { enabled: false, port: 0 };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return {
      enabled: parsed?.enabled === true,
      port: typeof parsed?.port === 'number' && parsed.port >= 0 && parsed.port <= 65535 ? parsed.port : 0,
      tokenEncrypted: typeof parsed?.tokenEncrypted === 'string' ? parsed.tokenEncrypted : undefined
    };
  } catch {
    return { enabled: false, port: 0 };
  }
}

function saveLocalApiState(userDataDir: string, state: LocalApiState): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(getStatePath(userDataDir), JSON.stringify(state, null, 2), 'utf-8');
}

/**
 * 本地 API 服务管理器：负责 token 加密存储、服务启停与状态查询。
 * 由主进程在 whenReady 按持久化状态恢复，在 before-quit 调用 stop()。
 */
export class LocalApiManager {
  private server: http.Server | null = null;
  private token: string | null = null;
  private activePort = 0;

  constructor(
    private readonly getUserData: () => string,
    private readonly getVersion: () => string,
    private readonly jobQueue: JobQueue,
    private readonly listPresets: () => { id: string; targetFormat: FileFormat; options: Record<string, unknown> }[]
  ) {}

  private decryptToken(encrypted: string | undefined): string | null {
    if (!encrypted || !safeStorage.isEncryptionAvailable()) return null;
    try {
      return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
    } catch {
      return null;
    }
  }

  private ensureToken(): string | null {
    const userData = this.getUserData();
    const state = loadLocalApiState(userData);
    const existing = this.decryptToken(state.tokenEncrypted);
    if (existing) return existing;
    if (!safeStorage.isEncryptionAvailable()) return null;
    const token = crypto.randomBytes(TOKEN_BYTES).toString('hex');
    const encrypted = safeStorage.encryptString(token).toString('base64');
    saveLocalApiState(userData, { ...state, tokenEncrypted: encrypted });
    return token;
  }

  getStatus(): LocalApiStatus {
    const encryptionAvailable = safeStorage.isEncryptionAvailable();
    const state = loadLocalApiState(this.getUserData());
    return {
      enabled: this.server !== null,
      port: this.activePort || state.port,
      url: this.server ? `http://${LOCAL_API_HOST}:${this.activePort}` : undefined,
      token: encryptionAvailable ? (this.token || this.decryptToken(state.tokenEncrypted) || undefined) : undefined,
      encryptionAvailable
    };
  }

  regenerateToken(): LocalApiStatus {
    const userData = this.getUserData();
    const state = loadLocalApiState(userData);
    if (!safeStorage.isEncryptionAvailable()) {
      return { ...this.getStatus(), error: '系统加密不可用，无法安全生成 Token' };
    }
    const token = crypto.randomBytes(TOKEN_BYTES).toString('hex');
    saveLocalApiState(userData, {
      ...state,
      tokenEncrypted: safeStorage.encryptString(token).toString('base64')
    });
    this.token = token;
    return this.getStatus();
  }

  async start(port?: number): Promise<LocalApiStatus> {
    if (this.server) return this.getStatus();
    const userData = this.getUserData();
    const token = this.ensureToken();
    if (!token) {
      return { ...this.getStatus(), error: '系统加密不可用，API 已拒绝启用' };
    }
    this.token = token;
    const state = loadLocalApiState(userData);
    const listenPort = typeof port === 'number' && port > 0 ? port : state.port;
    const deps: ApiDeps = {
      token,
      version: this.getVersion(),
      submit: (inputPath, targetFormat, presetId, outputDir) => {
        const preset = presetId ? this.listPresets().find(p => p.id === presetId) : undefined;
        return this.jobQueue.submit({
          source: 'manual',
          inputPath,
          options: {
            ...(preset?.options || {}),
            targetFormat,
            outputDir,
            conflictStrategy: 'auto-number'
          }
        }).jobId;
      },
      getJob: jobId => this.jobQueue.getJob(jobId)
    };
    return new Promise(resolve => {
      const server = http.createServer((req, res) => {
        void handleApiRequest(req, res, deps).catch(() => sendJson(res, 500, { error: 'Internal error' }));
      });
      server.on('error', err => {
        this.server = null;
        resolve({ ...this.getStatus(), error: err.message });
      });
      // 硬编码仅绑定 127.0.0.1
      server.listen(listenPort, LOCAL_API_HOST, () => {
        const addr = server.address();
        this.activePort = typeof addr === 'object' && addr ? addr.port : listenPort;
        this.server = server;
        saveLocalApiState(userData, { enabled: true, port: this.activePort, tokenEncrypted: loadLocalApiState(userData).tokenEncrypted });
        resolve(this.getStatus());
      });
    });
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.activePort = 0;
    if (server) {
      const state = loadLocalApiState(this.getUserData());
      saveLocalApiState(this.getUserData(), { ...state, enabled: false, port: 0 });
      await new Promise<void>(resolve => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    }
  }
}

