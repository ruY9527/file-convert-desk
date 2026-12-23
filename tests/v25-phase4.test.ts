import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DEFAULT_SETTINGS, HistoryEntry } from '../src/types';
import { normalizeSettings } from '../src/main/settings-store';
import { HOOK_TIMEOUT_MS, normalizeHookConfig, runPostProcessHook } from '../src/main/hook-runner';
import { computeLocalStats } from '../src/main/local-stats';

describe('v2.5 阶段 4：可选后处理脚本钩子安全', () => {
  test('默认完全关闭，任何异常字段都回退关闭', () => {
    expect(DEFAULT_SETTINGS.postProcessHook).toEqual({ enabled: false, scriptPath: '' });
    expect(normalizeSettings({}).postProcessHook?.enabled).toBe(false);
    expect(normalizeSettings({}).homeQuickPanelCollapsed).toBe(false);
    expect(normalizeHookConfig({ enabled: true, scriptPath: '' }).enabled).toBe(false);
    expect(normalizeHookConfig({ enabled: true, scriptPath: 123 }).enabled).toBe(false);
    expect(normalizeHookConfig({ enabled: 'true', scriptPath: '/tmp/a.sh' }).enabled).toBe(false);
  });

  test('禁用状态绝不调用 execFile', async () => {
    const spy = jest.fn();
    const res = await runPostProcessHook(
      { enabled: false, scriptPath: '/tmp/hook.sh' }, '/tmp/out.pdf', '/tmp/in.md', 'pdf', undefined,
      spy as never
    );
    expect(res.ran).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  test('启用后强制 execFile 数组传参、shell:false 与 30s 超时，并记录 stderr', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-hook-'));
    const script = path.join(dir, 'hook.sh');
    fs.writeFileSync(script, '#!/bin/sh\nexit 0\n', 'utf-8');
    const logs: string[] = [];
    let captured: { args: unknown[]; options: unknown } | null = null;
    const fakeExecFile = ((scriptPath: string, args: string[], options: unknown, cb: (e: null, stdout: string, stderr: string) => void) => {
      captured = { args: [scriptPath, ...args], options };
      cb(null, 'ok', 'warning line');
    }) as never;
    try {
      const res = await runPostProcessHook(
        { enabled: true, scriptPath: script },
        '/tmp/out.pdf', '/tmp/in.md', 'pdf',
        msg => logs.push(msg),
        fakeExecFile
      );
      expect(res.ran).toBe(true);
      expect(res.code).toBe(0);
      expect(captured).not.toBeNull();
      if (!captured) return;
      const c = captured as { args: string[]; options: Record<string, unknown> };
      expect(c.args).toEqual([script, '/tmp/out.pdf', '/tmp/in.md', 'pdf']);
      expect(c.options.timeout).toBe(HOOK_TIMEOUT_MS);
      expect(c.options.timeout).toBe(30000);
      expect(c.options.shell).toBe(false);
      expect(logs.join('\n')).toContain('warning line');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('hook-runner 源码不包含 shell 拼接或 exec( 调用', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/main/hook-runner.ts'), 'utf-8');
    expect(source).not.toMatch(/\bexec\(/);
    expect(source).toContain('execFile');
    expect(source).toContain('shell: false');
  });
});

describe('v2.5 阶段 4：纯本地统计', () => {
  const entry = (id: string, status: 'success' | 'error', sourceFormat: HistoryEntry['sourceFormat'], targetFormat: HistoryEntry['targetFormat'], createdAt: string): HistoryEntry => ({
    id, sourcePath: `/tmp/${id}.${sourceFormat}`, sourceName: `${id}.${sourceFormat}`,
    sourceFormat, targetFormat, outputPath: `/tmp/${id}.${targetFormat}`, status, createdAt, schemaVersion: 2
  });

  test('统计成功数、最常用路径与 PDF 压缩节省体积，仅使用本地数据', () => {
    const entries = [
      entry('a', 'success', 'md', 'pdf', '2026-12-23T10:00:00Z'),
      entry('b', 'success', 'md', 'pdf', '2026-12-23T09:00:00Z'),
      entry('c', 'success', 'docx', 'html', '2026-12-23T08:00:00Z'),
      entry('d', 'error', 'txt', 'pdf', '2026-12-23T07:00:00Z'),
      entry('e', 'success', 'txt', 'pdf', '2026-12-23T06:00:00Z')
    ];
    const stats = computeLocalStats(entries, [], p => {
      if (p === '/tmp/a.md' || p === '/tmp/b.md') return 1000;
      if (p === '/tmp/a.pdf' || p === '/tmp/b.pdf') return 400;
      return 500;
    });
    expect(stats.totalSuccess).toBe(4);
    expect(stats.topRoute).toBe('MD → PDF');
    expect(stats.pdfSavedBytes).toBe(1200); // (1000 - 400) * 2
    expect(stats.recent).toHaveLength(3);
    expect(stats.recent[0].id).toBe('a');
  });
});
