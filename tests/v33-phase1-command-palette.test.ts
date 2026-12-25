import * as fs from 'fs';
import * as path from 'path';
import { translate } from '../src/i18n';
import { DEFAULT_SETTINGS } from '../src/types';
import {
  buildCommandRegistry, filterCommands, fuzzyScore, CommandRegistryDeps
} from '../src/renderer/components/command-registry';
import { MENU_GROUPS } from '../src/renderer/components/pdf-tools/types';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

function makeDeps(): CommandRegistryDeps {
  const t = (key: Parameters<CommandRegistryDeps['t']>[0], params?: Record<string, string | number>) =>
    translate('zh-CN', key, params);
  const noop = () => {};
  return {
    t, resolvedTheme: 'light', queuePaused: false,
    historyEntries: [
      { id: 'h1', sourcePath: '/a/report.docx', sourceName: '季度报告.docx', sourceFormat: 'docx', targetFormat: 'pdf', outputPath: '/a/report.pdf', status: 'success', createdAt: '2026-12-24' },
      { id: 'h2', sourcePath: '/a/notes.md', sourceName: '会议纪要.md', sourceFormat: 'md', targetFormat: 'html', status: 'success', createdAt: '2026-12-24' }
    ],
    presets: [
      { id: 'p1', name: '归档 PDF', targetFormat: 'pdf', options: {}, createdAt: '', updatedAt: '' },
      { id: 'builtin', name: '内置', builtin: true, targetFormat: 'md', options: {}, createdAt: '', updatedAt: '' }
    ],
    recipes: [], onRunRecipe: noop,
    onAddFiles: noop, onAddFolder: noop, onClipboardPaste: noop, onOpenTaskCenter: noop, onOpenRedact: noop,
    onToggleTheme: noop, onOpenHelp: noop, onOpenDocs: noop, onOpenWhatsNew: noop,
    onToggleSidebar: noop, onOpenAutomation: noop, onPdfSubTab: noop, onDocToolsTab: noop,
    onQueuePause: noop, onQueueResume: noop, onQueueCancelPending: noop, onQueueClearFinished: noop,
    onSettingsTab: noop, onOpenRecentFile: noop, onApplyPreset: noop
  };
}

describe('v3.3 阶段 1：Ctrl/Cmd + K 全局命令面板', () => {
  test('模糊匹配支持中文、英文、拼音首字母、同义词与多词组合', () => {
    const cmd = { label: 'PDF 压缩', keywords: ['ys', 'yasuoshou', 'compress', 'shrink', '瘦身'] };
    expect(fuzzyScore('压缩', cmd)).toBeGreaterThan(0);
    expect(fuzzyScore('compress', cmd)).toBeGreaterThan(0);
    expect(fuzzyScore('ys', cmd)).toBeGreaterThan(0);
    expect(fuzzyScore('瘦身', cmd)).toBeGreaterThan(0);
    expect(fuzzyScore('pdf ys', cmd)).toBeGreaterThan(0);
    expect(fuzzyScore(' totally-unrelated ', cmd)).toBe(-1);
    expect(fuzzyScore('', cmd)).toBe(0);

    const ranked = filterCommands([
      cmd,
      { label: 'PDF 合并', keywords: ['hb', 'merge'] },
      { label: '添加水印', keywords: ['sy', 'watermark'] }
    ], 'ys');
    expect(ranked[0].label).toBe('PDF 压缩');
    expect(ranked.length).toBeGreaterThanOrEqual(1);
  });

  test('注册表覆盖全部快捷操作、19 个 PDF 子工具、文档工具、队列与设置分区', () => {
    const deps = makeDeps();
    const commands = buildCommandRegistry(deps);
    const ids = new Set(commands.map(c => c.id));

    for (const id of ['quick.add-files', 'quick.add-folder', 'quick.task-center', 'quick.redact',
      'quick.toggle-theme', 'quick.open-help', 'quick.open-docs', 'quick.projects']) {
      expect(ids.has(id)).toBe(true);
    }
    const allPdfTabs = MENU_GROUPS.flatMap(g => g.items.map(i => i.value));
    expect(allPdfTabs.length).toBe(22);
    for (const tab of allPdfTabs) expect(ids.has(`pdf.${tab}`)).toBe(true);

    for (const id of ['docs.diff', 'docs.split', 'docs.stats', 'docs.ocr']) expect(ids.has(id)).toBe(true);
    for (const id of ['queue.pause', 'queue.resume', 'queue.cancel-pending', 'queue.clear-finished']) {
      expect(ids.has(id)).toBe(true);
    }
    for (const id of ['settings.general', 'settings.output', 'settings.presets-ai', 'settings.plugins', 'settings.mcp', 'settings.diagnostics']) {
      expect(ids.has(id)).toBe(true);
    }
    // 动态项：最近 5 个文件只输出有 outputPath 的，预设仅输出自定义
    expect(commands.filter(c => c.id.startsWith('recent.file.')).length).toBe(1);
    expect(commands.filter(c => c.id.startsWith('recent.preset.')).length).toBe(1);
  });

  test('点击/回车命令动作正确触发对应回调', () => {
    const deps = makeDeps();
    const pdfTabs: string[] = [];
    const settingsTabs: string[] = [];
    deps.onPdfSubTab = tab => pdfTabs.push(tab);
    deps.onSettingsTab = tab => settingsTabs.push(tab);
    const commands = buildCommandRegistry(deps);

    const compress = filterCommands(commands, 'ys').find(c => c.id === 'pdf.compress');
    expect(compress).toBeDefined();
    compress!.action();
    expect(pdfTabs).toEqual(['compress']);

    const mcp = filterCommands(commands, 'mcp').find(c => c.id === 'settings.mcp');
    expect(mcp).toBeDefined();
    mcp!.action();
    expect(settingsTabs).toEqual(['mcp']);
  });

  test('四语言包包含全部命令面板键且无缺失', () => {
    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const) {
      expect(translate(locale, 'cmdPaletteTitle')).toBeTruthy();
      expect(translate(locale, 'cmdPalettePlaceholder')).toBeTruthy();
      expect(translate(locale, 'cmdPdfToolDesc', { name: 'PDF 工具箱' })).not.toContain('{name}');
      // 通过 getMissingKeys 校验整体键完整性
      const { getMissingKeys } = require('../src/i18n');
      expect(getMissingKeys(locale)).toEqual([]);
    }
  });

  test('CommandPalette 复用 useModalA11y/Icons 并支持键盘循环与无障碍，App 全局监听 Ctrl/Cmd+K', () => {
    const src = read('src/renderer/components/CommandPalette.tsx');
    expect(src).toContain('useModalA11y');
    expect(src).toContain('ArrowDown');
    expect(src).toContain('ArrowUp');
    expect(src).toContain("event.key === 'Enter'");
    expect(src).toContain('aria-selected');
    expect(src).toContain('role="listbox"');
    expect(src).not.toMatch(/window\.(alert|confirm|prompt)\s*\(/);

    const app = read('src/renderer/App.tsx');
    const main = read('src/renderer/components/MainContent.tsx');
    const modals = read('src/renderer/components/AppModals.tsx');
    expect(app).toContain("event.key.toLowerCase() === 'k'");
    expect(modals).toContain('<CommandPalette');
    expect(main).toContain('subTab={pdfSubTab}');
    expect(main).toContain('tab={docToolsTab}');

    const css = ['base.css', 'layout.css', 'components.css', 'tools.css', 'modals.css']
      .map(f => read(`src/renderer/styles/${f}`)).join('\n');
    expect(css).toContain('.cmd-palette-list');
    expect(css).toContain('max-height: min(52vh, 440px)');
    expect(DEFAULT_SETTINGS.locale).toBe('zh-CN');
  });
});
