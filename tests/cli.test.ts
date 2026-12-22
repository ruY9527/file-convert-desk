import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runCli } from '../src/cli';

describe('阶段 4：轻量 CLI', () => {
  let tmp: string;
  let userDataDir: string;
  const stderr: string[] = [];

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-cli-'));
    userDataDir = path.join(tmp, 'userData');
    stderr.length = 0;
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const run = (args: string[]) => runCli(args, { userDataDir, stderr: msg => stderr.push(msg) });

  test('presets list --json：stdout 仅含合法 JSON 且退出码 0', async () => {
    const result = await run(['presets', 'list', '--json']);
    expect(result.exitCode).toBe(0);
    const presets = JSON.parse(result.stdout) as { id: string; builtin?: boolean }[];
    expect(presets.length).toBeGreaterThanOrEqual(4);
    expect(presets.some(p => p.id === 'academic-pdf' && p.builtin)).toBe(true);
  });

  test('参数错误与不存在文件返回退出码 1', async () => {
    expect((await run(['convert', '/in/a.md', '--json'])).exitCode).toBe(1);
    expect((await run(['unknown'])).exitCode).toBe(1);
    expect((await run(['convert', path.join(tmp, 'missing.md'), '-t', 'txt', '--json'])).exitCode).toBe(1);
  });

  test('convert 成功：退出码 0，JSON 含结果，进度走 stderr', async () => {
    const input = path.join(tmp, 'note.md');
    fs.writeFileSync(input, '# 标题\n\n正文内容');
    const result = await run(['convert', input, '-t', 'txt', '-o', tmp, '--json']);
    expect(result.exitCode).toBe(0);
    const payload = JSON.parse(result.stdout) as { summary: { total: number; succeeded: number }; results: { success: boolean }[] };
    expect(payload.summary).toEqual({ total: 1, succeeded: 1, failed: 0 });
    expect(payload.results[0].success).toBe(true);
    expect(stderr.join('\n')).toContain('转换中');
  });

  test('batch 支持并发参数与目录扫描', async () => {
    const inputDir = path.join(tmp, 'in');
    fs.mkdirSync(inputDir);
    fs.writeFileSync(path.join(inputDir, 'a.md'), '# A');
    fs.writeFileSync(path.join(inputDir, 'b.md'), '# B');
    const result = await run(['batch', inputDir, '-t', 'txt', '-o', tmp, '--concurrency', '2', '--json']);
    expect(result.exitCode).toBe(0);
    const payload = JSON.parse(result.stdout) as { summary: { total: number; succeeded: number } };
    expect(payload.summary.total).toBe(2);
    expect(payload.summary.succeeded).toBe(2);
    expect(stderr.join('\n')).toContain('扫描到 2 个可转换文件');
  });

  test('未知预设给出明确错误', async () => {
    const result = await run(['convert', '/in/a.md', '-t', 'txt', '--preset', 'not-exist', '--json']);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error).toContain('找不到预设');
  });
});


describe('阶段 4：Windows 用户级右键菜单', () => {
  const originalPlatform = process.platform;
  const execFileSync = jest.fn();

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    jest.resetModules();
    jest.doMock('child_process', () => ({ execFileSync }));
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
    jest.dontMock('child_process');
    jest.clearAllMocks();
  });

  test('仅写入 HKCU 用户级键，并通过 --convert 参数回传应用', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { setWindowsContextMenu } = require('../src/main/context-menu') as typeof import('../src/main/context-menu');
    const res = setWindowsContextMenu(true, 'C:////Program Files\\fcd\\fcd.exe');
    expect(res.ok).toBe(true);
    const calls = execFileSync.mock.calls.map(call => call[1] as string[]);
    expect(calls[0][1]).toContain('HKCU\\Software\\Classes\\*\\shell\\FileConvertDesk');
    expect(calls[1].join(' ')).toContain('--convert');
    expect(calls.every(args => !args.join(' ').includes('HKLM'))).toBe(true);
  });

  test('关闭时干净卸载右键菜单', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { setWindowsContextMenu } = require('../src/main/context-menu') as typeof import('../src/main/context-menu');
    const res = setWindowsContextMenu(false, 'unused');
    expect(res.ok).toBe(true);
    expect(execFileSync.mock.calls[0][1][0]).toBe('delete');
  });
});
