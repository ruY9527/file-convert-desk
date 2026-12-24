import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  disableAllPlugins, getPluginsDir, loadEnabledPlugin, loadEnabledPluginIds,
  normalizeManifest, runEnabledPostProcessors, scanPlugins, setPluginEnabled,
  withTimeout
} from '../src/main/plugin-loader';
import type { PluginDescriptor } from '../src/types/plugin';

function createPluginDir(userData: string, id: string, manifest: object, jsCode?: string): string {
  const dir = path.join(getPluginsDir(userData), id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify(manifest), 'utf-8');
  if (jsCode !== undefined) fs.writeFileSync(path.join(dir, 'index.js'), jsCode, 'utf-8');
  return dir;
}

const validManifest = (id: string, kind = 'post-processor') => ({
  id, name: id, version: '1.0.0', apiVersion: '1', kind, entry: 'index.js'
});

describe('v3.0 阶段 3：轻量本地插件机制与安全铁律', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-plugin-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  test('新发现插件默认 disabled，绝不加载其代码', () => {
    let loaded = false;
    createPluginDir(tmp, 'sample', validManifest('sample'), 'module.exports = { onAfterConvert: async () => {} };');
    const list = scanPlugins(tmp);
    expect(list).toHaveLength(1);
    expect(list[0].enabled).toBe(false);
    expect(loadEnabledPlugin(list[0], () => { loaded = true; return {}; })).toBeNull();
    expect(loaded).toBe(false);
    expect(loadEnabledPluginIds(tmp).size).toBe(0);
  });

  test('显式启用后才加载，安全模式一键禁用全部', () => {
    createPluginDir(tmp, 'sample', validManifest('sample'),
      'module.exports = { onAfterConvert: async () => {} };');
    let enabled = scanPlugins(tmp);
    enabled = setPluginEnabled(tmp, 'sample', true);
    expect(enabled[0].enabled).toBe(true);
    expect(loadEnabledPlugin(enabled[0], () => ({ onAfterConvert: async () => {} }))).not.toBeNull();
    const disabled = disableAllPlugins(tmp);
    expect(disabled[0].enabled).toBe(false);
    expect(loadEnabledPluginIds(tmp).size).toBe(0);
  });

  test('报错插件与超时插件被隔离，不影响内置转换与其他插件', async () => {
    createPluginDir(tmp, 'boom', validManifest('boom'),
      'module.exports = { onAfterConvert: async () => { throw new Error("plugin crashed"); } };');
    createPluginDir(tmp, 'ok', validManifest('ok'),
      'module.exports = { onAfterConvert: async () => {} };');
    setPluginEnabled(tmp, 'boom', true);
    setPluginEnabled(tmp, 'ok', true);
    const logs: string[] = [];
    const ctx = { inputPath: '/a.md', outputPath: '/a.pdf', targetFormat: 'pdf' as const, logger: () => {} };
    const results = await runEnabledPostProcessors(tmp, ctx, msg => logs.push(msg));
    expect(results).toHaveLength(2);
    expect(results.find(r => r.pluginId === 'boom')?.ok).toBe(false);
    expect(results.find(r => r.pluginId === 'ok')?.ok).toBe(true);
    expect(logs.some(l => l.includes('已隔离'))).toBe(true);

    // withTimeout 超时保护
    await expect(withTimeout(new Promise(() => {}), 10, '测试插件')).rejects.toThrow('超时');
  });

  test('normalizeManifest 拒绝路径穿越、绝对路径与错误 apiVersion', () => {
    expect(normalizeManifest(validManifest('good'))).not.toBeNull();
    expect(normalizeManifest({ ...validManifest('bad'), entry: '../evil.js' })).toBeNull();
    expect(normalizeManifest({ ...validManifest('bad'), entry: '/tmp/evil.js' })).toBeNull();
    expect(normalizeManifest({ ...validManifest('bad'), apiVersion: '99' })).toBeNull();
    expect(normalizeManifest({ ...validManifest('bad'), id: 'bad/id' })).toBeNull();
    expect(normalizeManifest({ ...validManifest('bad'), kind: 'unknown' })).toBeNull();
  });

  test('非法 plugin.json 被记录为 error 且默认禁用', () => {
    const dir = path.join(getPluginsDir(tmp), 'broken');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.json'), '{not valid json');
    const list = scanPlugins(tmp);
    expect(list).toHaveLength(1);
    expect(list[0].enabled).toBe(false);
    expect(list[0].error).toBeTruthy();
  });

  test('未显式启用时 runEnabledPostProcessors 不执行任何插件', async () => {
    let called = false;
    createPluginDir(tmp, 'sample', validManifest('sample'),
      'module.exports = { onAfterConvert: async () => {} };');
    const results = await runEnabledPostProcessors(
      tmp,
      { inputPath: '/a.md', outputPath: '/a.pdf', targetFormat: 'pdf', logger: () => {} },
      () => {},
      () => { called = true; return { onAfterConvert: async () => {} }; }
    );
    expect(results).toEqual([]);
    expect(called).toBe(false);
  });

  test('主进程 onSuccess 已接入 post-processor 插件且异常隔离', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/main/index.ts'), 'utf-8');
    const router = fs.readFileSync(path.join(process.cwd(), 'src/main/post-process-router.ts'), 'utf-8');
    const loader = fs.readFileSync(path.join(process.cwd(), 'src/main/plugin-loader.ts'), 'utf-8');
    const ipc = fs.readFileSync(path.join(process.cwd(), 'src/main/ipc/plugin-ipc.ts'), 'utf-8');
    expect(src).toContain('dispatchPostProcess');
    expect(router).toContain('runEnabledPostProcessors');
    expect(loader).toContain('try {');
    expect(loader).toContain('withTimeout');
    expect(ipc).toContain("'plugin-disable-all'");
  });
});
