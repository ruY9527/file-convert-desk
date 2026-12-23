import * as fs from 'fs';
import * as path from 'path';
import { RELEASE_NOTES, getReleaseNote } from '../src/renderer/config/release-notes';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf-8');

describe('v2.7 阶段 4：导航收口与 What\'s New', () => {
  test('侧边栏导航项收口为 6 项且含单个「文档工具」入口', () => {
    const sidebar = read('src/renderer/components/Sidebar.tsx');
    const match = sidebar.match(/export const NAV_ORDER: NavKey\[\] = \[([^\]]+)\]/);
    expect(match).not.toBeNull();
    const keys = (match![1].match(/'/g) || []).length / 2;
    expect(keys).toBe(6);
    expect(sidebar).toContain("'doc-tools'");
    expect(sidebar).toContain('navDocTools');
    expect(sidebar).toContain('DocTools');
  });

  test('文档工具聚合四个子功能并复用 Icons 与统一控件阶梯', () => {
    const view = read('src/renderer/components/DocToolsView.tsx');
    expect(view).toContain('DocDiffView');
    expect(view).toContain('DocSplitMergeView');
    expect(view).toContain('DocStatsView');
    expect(view).toContain('OcrView');
    const icons = read('src/renderer/components/Icons.tsx');
    expect(icons).toContain('DocTools');
    expect(icons).toContain('strokeWidth={1.75}');
  });

  test('快捷键覆盖 1~6 导航', () => {
    const app = read('src/renderer/App.tsx');
    expect(app).toContain('/^[1-6]$/');
    expect(app).toContain('NAV_ORDER[Number(key) - 1]');
  });

  test('WhatsNewModal 接入 useModalA11y，lastSeenVersion 持久化并可在帮助中回看', () => {
    const modal = read('src/renderer/components/WhatsNewModal.tsx');
    expect(modal).toContain('useModalA11y');
    const app = read('src/renderer/App.tsx');
    expect(app).toContain('lastSeenVersion');
    expect(app).toContain('whatsNewOpen');
    expect(app).toContain('onOpenWhatsNew');
    const settings = read('src/main/settings-store.ts');
    expect(settings).toContain('lastSeenVersion');
    const types = read('src/types/index.ts');
    expect(types).toContain('lastSeenVersion');
  });

  test('版本亮点配置含 2.7.0 静态摘要', () => {
    expect(RELEASE_NOTES.some(note => note.version === '2.7.0')).toBe(true);
    const note27 = getReleaseNote('2.7.0');
    expect(note27).toBeDefined();
    expect(note27!.highlights.length).toBeGreaterThanOrEqual(3);
    expect(getReleaseNote('0.0.0')).toBeUndefined();
  });

  test('四语言 i18n key 完整对齐', () => {
    const locales = ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'];
    const keyOf = (content: string) =>
      Array.from(content.matchAll(/^\s{2}([A-Za-z0-9_]+):\s/gm)).map(m => m[1]);
    const base = keyOf(read('src/i18n/zh-CN.ts'));
    expect(base).toContain('navDocTools');
    expect(base).toContain('whatsNewTitle');
    expect(base).toContain('ocrProofreadHint');
    for (const locale of locales) {
      const keys = new Set(keyOf(read(`src/i18n/${locale}.ts`)));
      for (const key of base) {
        expect(keys.has(key)).toBe(true);
      }
    }
  });

  test('保持无 window.alert/confirm/prompt 与 Out of Scope 约束', () => {
    const src = read('src/renderer/App.tsx');
    expect(src).not.toMatch(/window\.(alert|confirm|prompt)\(/);
    const pkg = JSON.parse(read('package.json'));
    expect(Number(pkg.version.split('.')[0])).toBeGreaterThanOrEqual(2);
    expect(pkg.dependencies['diff']).toBeDefined();
    expect(pkg.dependencies['tesseract.js']).toBeDefined();
  });
});
