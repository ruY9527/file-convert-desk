import * as fs from 'fs';
import * as path from 'path';
import { getMissingKeys, LOCALES } from '../src/i18n';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf-8');

describe('v3.0.0 正式版四阶段契约与交付自检', () => {
  test('版本号四语言与文档全面对齐', () => {
    const pkg = JSON.parse(read('package.json'));
    const minor = pkg.version.split('.').slice(0, 2).join('.');
    expect(read('src/renderer/config/release-notes.ts')).toContain(`version: '${pkg.version}'`);
    expect(read('src/renderer/config/release-notes.ts')).toContain("version: '3.0.0'");
    expect(read('CHANGELOG.md')).toContain(`## v${pkg.version}`);
    expect(read('README.md')).toContain(`v${minor}`);
    expect(read('website/src/config/site.ts')).toContain(`v${minor} · 完全离线`);
    for (const locale of LOCALES) expect(getMissingKeys(locale.value)).toEqual([]);
  });

  test('四阶段核心文件齐备', () => {
    const required = [
      'src/renderer/components/OnboardingModal.tsx',
      'src/main/project-store.ts',
      'src/main/ipc/project-ipc.ts',
      'src/renderer/components/ProjectBuildPanel.tsx',
      'src/types/plugin.ts',
      'src/main/plugin-loader.ts',
      'src/main/ipc/plugin-ipc.ts',
      'src/renderer/components/PluginsPanel.tsx',
      'docs/PLUGIN_GUIDE.md',
      'src/main/local-api.ts',
      'src/main/ipc/local-api-ipc.ts',
      'src/renderer/components/LocalApiPanel.tsx',
      'src/renderer/components/DocsModal.tsx',
      'src/renderer/config/offline-docs.ts'
    ];
    for (const rel of required) expect(fs.existsSync(path.join(root, rel))).toBe(true);
  });

  test('分发矩阵含 Windows Portable 与 macOS 多架构', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.build.win.target).toEqual(expect.arrayContaining(['nsis', 'portable', 'zip']));
    const macTargets = pkg.build.mac.target.map((t: unknown) =>
      typeof t === 'string' ? t : (t as { target?: string })?.target);
    const macArches = [
      ...(Array.isArray(pkg.build.mac.arch) ? pkg.build.mac.arch : []),
      ...pkg.build.mac.target.flatMap((t: unknown) =>
        typeof t === 'object' && t && 'arch' in t ? ((t as { arch?: string[] }).arch || []) : [])
    ];
    expect(macTargets).toEqual(expect.arrayContaining(['dmg', 'zip']));
    expect(macArches).toEqual(expect.arrayContaining(['arm64', 'x64']));
    expect(pkg.build.linux.target).toEqual(expect.arrayContaining(['AppImage', 'deb']));
  });

  test('安全红线：默认离线、本地 API 默认关闭、插件默认禁用', () => {
    const api = read('src/main/local-api.ts');
    expect(api).toContain("export const LOCAL_API_HOST = '127.0.0.1'");
    expect(api).toContain('crypto.timingSafeEqual');
    expect(api).toContain('safeStorage.encryptString');
    const plugin = read('src/main/plugin-loader.ts');
    expect(plugin).toContain('enabled: enabledIds.has(manifest.id)');
    expect(plugin).toContain('withTimeout');
    const index = read('src/main/index.ts');
    expect(index).toContain('loadLocalApiState');
    expect(index).toContain('localApiManager.stop()');
    expect(index.split('\n').length).toBeLessThanOrEqual(250);
  });

  test('QA 清单覆盖 v3.0 新特性 31~36 项', () => {
    const qa = read('plan/v3.0-QA手测清单.md');
    for (const n of [31, 32, 33, 34, 35, 36]) expect(qa).toContain(`- [ ] ${n}.`);
    expect(qa).toContain('___ / 36');
  });
});
