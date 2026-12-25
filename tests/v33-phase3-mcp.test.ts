import { PassThrough } from 'stream';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  assertAllowedPath, buildMcpClientConfig, handleMcpRequest, isPathInAllowedDirs,
  MCP_TOOLS, McpSecurityError, McpToolDeps, runMcpStdio
} from '../src/main/mcp-server';
import { DEFAULT_SETTINGS } from '../src/types';
import { normalizeSettings } from '../src/main/settings-store';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

function writeSettings(userDataDir: string, enabled: boolean, allowedDirs: string[]): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(path.join(userDataDir, 'settings.json'), JSON.stringify({
    ...DEFAULT_SETTINGS,
    mcpConfig: { enabled, allowedDirs }
  }), 'utf-8');
}

describe('v3.3 阶段 3：本地 MCP Server 与白名单安全保护', () => {
  let tmp: string;
  let allowed: string;
  let outside: string;
  let deps: McpToolDeps;
  let enabled: boolean;
  let allowedDirs: string[];

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v33-mcp-'));
    allowed = path.join(tmp, 'allowed');
    outside = path.join(tmp, 'outside');
    fs.mkdirSync(allowed, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    enabled = false;
    allowedDirs = [];
    deps = {
      userDataDir: path.join(tmp, 'userData'),
      isEnabled: () => enabled,
      getAllowedDirs: () => allowedDirs,
      version: '3.3.0'
    };
  });

  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  test('默认关闭且默认空白名单，归一化容错', () => {
    expect(DEFAULT_SETTINGS.mcpConfig).toEqual({ enabled: false, allowedDirs: [] });
    expect(normalizeSettings({}).mcpConfig).toEqual({ enabled: false, allowedDirs: [] });
    expect(normalizeSettings({ mcpConfig: { enabled: true, allowedDirs: [allowed, allowed, '', 42] } }).mcpConfig)
      .toEqual({ enabled: true, allowedDirs: [allowed] });
    expect(normalizeSettings({ mcpConfig: 'broken' }).mcpConfig).toEqual({ enabled: false, allowedDirs: [] });
  });

  test('白名单路径校验：严格包含、防 .. 穿越、防同前缀误判、Windows 大小写不敏感', () => {
    const file = path.join(allowed, 'Note.md');
    fs.writeFileSync(file, '# 标题');
    allowedDirs = [allowed];
    expect(isPathInAllowedDirs(file, allowedDirs)).toBe(true);
    expect(assertAllowedPath(file, allowedDirs)).toBe(path.resolve(file));

    // .. 穿越到白名单外
    expect(isPathInAllowedDirs(path.join(allowed, '../outside/secret.txt'), allowedDirs)).toBe(false);
    expect(() => assertAllowedPath(path.join(allowed, '../outside/secret.txt'), allowedDirs))
      .toThrow(McpSecurityError);
    // 同前缀但非子目录（allowed2 不属于 allowed）
    expect(isPathInAllowedDirs(`${allowed}2/secret.txt`, allowedDirs)).toBe(false);
    // 空/null 字节/非字符串
    expect(isPathInAllowedDirs('', allowedDirs)).toBe(false);
    expect(isPathInAllowedDirs(`${file}\0.png`, allowedDirs)).toBe(false);
    expect(isPathInAllowedDirs(123 as unknown as string, allowedDirs)).toBe(false);
    // 白名单为空一律拒绝
    expect(isPathInAllowedDirs(file, [])).toBe(false);
    expect(() => assertAllowedPath(file, [])).toThrow(/白名单目录为空/);
  });

  test('Windows 大小写不敏感校验（模拟 win32）', () => {
    const original = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    try {
      const { isPathContained } = require('../src/main/mcp-server');
      expect(isPathContained('C:\\Docs\\Report.md', 'c:\\docs')).toBe(true);
      expect(isPathContained('C:\\Docs2\\Report.md', 'c:\\docs')).toBe(false);
      expect(isPathContained(path.win32.resolve('C:\\Docs\\..\\Secret.md'), 'c:\\docs')).toBe(false);
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true });
    }
  });

  test('initialize / ping / tools/list 返回标准 JSON-RPC 2.0 与 12 个工具', async () => {
    expect(MCP_TOOLS.map(t => t.name)).toEqual([
      'convert_document', 'get_document_stats', 'extract_pdf_pages',
      'redact_text', 'diff_documents', 'list_presets', 'list_supported_formats',
      'merge_pdfs', 'compress_pdf', 'run_project', 'search_documents', 'mail_merge',
      'inspect_pdf_form', 'extract_pdf_forms_to_table', 'merge_tables',
      'extract_pdf_annotations', 'apply_bates_numbering'
    ]);
    const init = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, deps);
    expect(init?.result).toMatchObject({ protocolVersion: '2024-11-05', capabilities: { tools: {} } });
    expect((await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'ping' }, deps))?.result).toEqual({});
    const list = await handleMcpRequest({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, deps);
    expect((list?.result as { tools: unknown[] }).tools).toHaveLength(17);
    expect(await handleMcpRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }, deps)).toBeNull();
    expect((await handleMcpRequest({ jsonrpc: '2.0', id: 4, method: 'unknown' }, deps))?.error?.code).toBe(-32601);
    expect((await handleMcpRequest({ jsonrpc: '1.0', id: 5, method: 'ping' }, deps))?.error?.code).toBe(-32600);
  });

  test('默认关闭时所有 tools/call 明确拒绝', async () => {
    const res = await handleMcpRequest({
      jsonrpc: '2.0', id: 7, method: 'tools/call',
      params: { name: 'list_presets', arguments: {} }
    }, deps);
    expect(res?.result).toMatchObject({ isError: true });
    expect(JSON.stringify(res?.result)).toContain('未启用');
  });

  test('启用后白名单内正常响应，越界路径一律拒绝', async () => {
    enabled = true;
    allowedDirs = [allowed];
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await handleMcpRequest({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } }, deps);
      return res?.result as { isError: boolean; content: { type: string; text: string }[] };
    };

    const presets = await call('list_presets', {});
    expect(presets.isError).toBe(false);
    expect(JSON.parse(presets.content[0].text).presets.length).toBeGreaterThan(0);

    const formats = await call('list_supported_formats', {});
    expect(formats.isError).toBe(false);
    expect(Object.keys(JSON.parse(formats.content[0].text).capabilities)).toContain('md');

    const redacted = await call('redact_text', { text: '联系 13800138000 或 test@example.com' });
    expect(redacted.isError).toBe(false);
    const redactedText = JSON.parse(redacted.content[0].text).redactedText as string;
    expect(redactedText).toContain('****');
    expect(redactedText).not.toContain('13800138000');
    expect(redactedText).not.toContain('test@example.com');

    const doc = path.join(allowed, 'input.md');
    const other = path.join(allowed, 'other.md');
    fs.writeFileSync(doc, '# 标题\n第一段内容');
    fs.writeFileSync(other, '# 标题\n第二段内容');
    const stats = await call('get_document_stats', { inputPath: doc });
    expect(stats.isError).toBe(false);
    expect(JSON.parse(stats.content[0].text).item.stats).toBeDefined();

    const diff = await call('diff_documents', { leftPath: doc, rightPath: other });
    expect(diff.isError).toBe(false);
    expect(JSON.parse(diff.content[0].text).summary.modifiedLines).toBeGreaterThan(0);

    const converted = await call('convert_document', { inputPath: doc, targetFormat: 'txt', outputDir: allowed });
    expect(converted.isError).toBe(false);
    const outPath = JSON.parse(converted.content[0].text).outputPath as string;
    expect(outPath.startsWith(path.resolve(allowed))).toBe(true);
    expect(fs.existsSync(outPath)).toBe(true);

    const denied = await call('get_document_stats', { inputPath: path.join(outside, 'secret.md') });
    expect(denied.isError).toBe(true);
    expect(denied.content[0].text).toContain('白名单');

    const traversal = await call('convert_document', {
      inputPath: doc, targetFormat: 'txt', outputDir: path.join(allowed, '..', 'outside')
    });
    expect(traversal.isError).toBe(true);
    expect(traversal.content[0].text).toContain('白名单');

    const pdfDenied = await call('extract_pdf_pages', {
      inputPath: path.join(outside, 'a.pdf'), pageRanges: '1-2', outputDir: allowed
    });
    expect(pdfDenied.isError).toBe(true);
  });

  test('stdio 传输逐行返回 JSON-RPC 响应，客户端配置 JSON 含可执行路径', async () => {
    enabled = true;
    allowedDirs = [allowed];
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: string[] = [];
    output.on('data', chunk => chunks.push(chunk.toString('utf-8')));
    const promise = runMcpStdio(deps, input, output);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })}\n`);
    input.write('not-json\n');
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_presets', arguments: {} } })}\n`);
    input.end();
    await promise;
    const lines = chunks.join('').trim().split('\n').map(line => JSON.parse(line));
    expect(lines).toHaveLength(3);
    expect(lines[0].id).toBe(1);
    expect(lines[1].error.code).toBe(-32700);
    expect(lines[2].result.isError).toBe(false);

    const cfg = buildMcpClientConfig({ execPath: 'C:/app/electron.exe', cliPath: 'C:/app/dist/cli/index.js', electronRuntime: true });
    expect(cfg.mcpServers['file-convert-desk'].command).toBe('C:/app/electron.exe');
    expect(cfg.mcpServers['file-convert-desk'].args).toEqual(['C:/app/dist/cli/index.js', 'mcp']);
    expect(cfg.mcpServers['file-convert-desk'].env?.ELECTRON_RUN_AS_NODE).toBe('1');
  });

  test('fcd mcp 子命令可实际启动并响应 tools/list 与越界拦截', () => {
    const configRoot = path.join(tmp, 'cli-userData');
    const userData = process.platform === 'darwin'
      ? path.join(configRoot, 'Library', 'Application Support', 'file-convert-desk')
      : path.join(configRoot, 'file-convert-desk');
    writeSettings(userData, true, [allowed]);
    const cli = path.join(ROOT, 'dist', 'cli', 'index.js');
    expect(fs.existsSync(cli)).toBe(true);
    const requests = [
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_document_stats', arguments: { inputPath: path.join(outside, 'x.md') } } }
    ].map(r => JSON.stringify(r)).join('\n') + '\n';
    const env = { ...process.env, APPDATA: configRoot, XDG_CONFIG_HOME: configRoot, HOME: configRoot };
    const res = spawnSync(process.execPath, [cli, 'mcp'], { input: requests, encoding: 'utf-8', env, timeout: 20000 });
    expect(res.error).toBeUndefined();
    const lines = res.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    expect(lines).toHaveLength(2);
    expect(lines[0].result.tools).toHaveLength(17);
    expect(lines[1].result.isError).toBe(true);
    expect(lines[1].result.content[0].text).toContain('白名单');
  });

  test('IPC / Preload / UI 与设置页契约齐备', () => {
    expect(read('src/main/ipc/mcp-ipc.ts')).toContain("'mcp-copy-client-config'");
    expect(read('src/main/preload.ts')).toContain('mcpCopyClientConfig');
    expect(read('src/renderer/electron.d.ts')).toContain('mcpCopyClientConfig');
    expect(read('src/renderer/components/MainContent.tsx')).toContain('<McpPanel');
    expect(read('src/renderer/components/McpPanel.tsx')).toContain('mcpCopyClientConfig');
  });
});
