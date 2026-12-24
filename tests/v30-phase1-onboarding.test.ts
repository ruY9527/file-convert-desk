import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { shouldShowOnboarding, loadSettings, saveSettings, getSettingsPath } from '../src/main/settings-store';
import { getMissingKeys } from '../src/i18n';
import { LOCALES } from '../src/i18n';

const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8'));

describe('v3.0 阶段 1：3 步首次引导与正式分发配置', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-onboarding-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  test('shouldShowOnboarding 纯函数：仅全新安装且未完成引导时返回 true', () => {
    expect(shouldShowOnboarding(false, undefined)).toBe(true);
    expect(shouldShowOnboarding(false, false)).toBe(true);
    expect(shouldShowOnboarding(false, true)).toBe(false);
    // 老用户升级：已有 settings.json，无论 onboardingCompleted 为何都不弹
    expect(shouldShowOnboarding(true, undefined)).toBe(false);
    expect(shouldShowOnboarding(true, false)).toBe(false);
    expect(shouldShowOnboarding(true, true)).toBe(false);
  });

  test('老用户升级（无 onboardingCompleted 字段的 v2.x settings.json）绝不弹引导且数据无损', () => {
    const file = getSettingsPath(tmp);
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 2, locale: 'en-US', themeMode: 'dark', lastSeenVersion: '2.9.0' }), 'utf-8');
    const hadSettingsAtStartup = fs.existsSync(file);
    const settings = loadSettings(tmp);
    expect(shouldShowOnboarding(hadSettingsAtStartup, settings.onboardingCompleted)).toBe(false);
    expect(settings.locale).toBe('en-US');
    expect(settings.themeMode).toBe('dark');
    expect(settings.lastSeenVersion).toBe('2.9.0');
  });

  test('全新安装：完成/跳过后写入 onboardingCompleted: true，重启不再弹', () => {
    const file = getSettingsPath(tmp);
    expect(fs.existsSync(file)).toBe(false);
    expect(shouldShowOnboarding(fs.existsSync(file), loadSettings(tmp).onboardingCompleted)).toBe(true);
    saveSettings(tmp, { onboardingCompleted: true, locale: 'ja-JP', themeMode: 'light', outputMode: 'same-dir' });
    expect(shouldShowOnboarding(fs.existsSync(file), loadSettings(tmp).onboardingCompleted)).toBe(false);
    const saved = loadSettings(tmp);
    expect(saved.onboardingCompleted).toBe(true);
    expect(saved.locale).toBe('ja-JP');
    expect(saved.themeMode).toBe('light');
    expect(saved.outputMode).toBe('same-dir');
  });

  test('OnboardingModal 接入 useModalA11y 且包含 3 步与跳过按钮', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/renderer/components/OnboardingModal.tsx'), 'utf-8');
    expect(src).toContain('useModalA11y');
    expect(src).toContain("onboardingStep1");
    expect(src).toContain("onboardingStep2");
    expect(src).toContain("onboardingStep3");
    expect(src).toContain('onboardingSkip');
    expect(src).toContain('onboardingCompleted');
  });

  test('主进程 get-onboarding-state 使用启动瞬间快照判定全新安装', () => {
    const index = fs.readFileSync(path.join(process.cwd(), 'src/main/index.ts'), 'utf-8');
    const system = fs.readFileSync(path.join(process.cwd(), 'src/main/ipc/system-ipc.ts'), 'utf-8');
    expect(index).toContain('hadSettingsAtStartup');
    expect(system).toContain("'get-onboarding-state'");
    expect(system).toContain('shouldShowOnboarding');
  });

  test('分发矩阵：Windows portable、macOS 多架构、Linux AppImage/deb 齐备', () => {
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

  test('四语言 i18n key 完整对齐且含引导文案', () => {
    for (const locale of LOCALES) {
      expect(getMissingKeys(locale.value)).toEqual([]);
    }
    const zh = fs.readFileSync(path.join(process.cwd(), 'src/i18n/zh-CN.ts'), 'utf-8');
    expect(zh).toContain('onboardingTitle');
    expect(zh).toContain('onboardingPrivacy');
  });
});
