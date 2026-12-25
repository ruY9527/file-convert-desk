import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf-8');

describe('v2.9 阶段 4：文档/官网对齐与 QA 清单', () => {
  test('package.json / README / CHANGELOG / website / release-notes 版本一致', () => {
    const pkg = JSON.parse(read('package.json'));
    const minor = pkg.version.split('.').slice(0, 2).join('.');
    const site = read('website/src/config/site.ts');
    expect(site).toContain(`v${minor} · 完全离线 · MIT 开源`);
    expect(site).toContain(`v${minor} · Fully Offline · MIT Open Source`);
    expect(read('CHANGELOG.md')).toContain('## v3.0.0');
    expect(read('CHANGELOG.md')).toContain('## v2.9.0');
    expect(read('src/renderer/config/release-notes.ts')).toContain("version: '3.0.0'");
    expect(read('README.md')).toContain('v3.0');
  });

  test('官网格式矩阵与桌面端能力对齐（含 EML、14+ 格式）', () => {
    const site = read('website/src/config/site.ts');
    expect(site).toContain("{ id: 'eml', label: 'EML'");
    expect(site).toContain("targets: ['pdf', 'docx', 'md', 'html', 'txt', 'csv', 'xlsx', 'epub']");
    expect(site).toContain('28');
    expect(site).not.toContain('v2.5 ·');
    expect(read('README.md')).toContain('EML');
  });

  test('QA 清单覆盖真机验收项与关键安全/跨平台维度', () => {
    const qa = read('plan/v3.0-QA手测清单.md');
    const items = qa.match(/^- \[ \]\s+\d+\./gm) || [];
    expect(items.length).toBeGreaterThanOrEqual(25);
    expect(items.length).toBeLessThanOrEqual(36);
    for (const keyword of ['离线', 'CSP', 'will-navigate', 'API Key', '高 DPI', 'macOS', 'Windows', '四语言', '深浅主题', '资源']) {
      expect(qa).toContain(keyword);
    }
  });

  test('主进程入口收敛，IPC 按领域拆分且 build.files 排除冗余目录', () => {
    const mainLines = read('src/main/index.ts').split('\n').length;
    expect(mainLines).toBeLessThanOrEqual(250);
    expect(mainLines).toBeGreaterThanOrEqual(200);
    for (const mod of ['index', 'convert-ipc', 'pdf-ipc', 'history-preset-ipc', 'automation-ipc', 'system-ipc', 'context', 'validate']) {
      expect(fs.existsSync(path.join(root, 'src/main/ipc', `${mod}.ts`))).toBe(true);
    }
    const files = JSON.parse(read('package.json')).build.files as string[];
    for (const pattern of ['!**/*.map', '!**/*.d.ts', '!tests/**/*', '!plan/**/*', '!website/**/*', '!coverage/**/*', '!.github/**/*', '!scripts/**/*']) {
      expect(files).toContain(pattern);
    }
  });

  test('Vite manualChunks 与 App 非首屏懒加载就位', () => {
    const vite = read('vite.config.ts');
    expect(vite).toContain('manualChunks');
    expect(vite).toContain('react-vendor');
    expect(vite).toContain('markdown-vendor');
    const app = read('src/renderer/App.tsx');
    const main = read('src/renderer/components/MainContent.tsx');
    const modals = read('src/renderer/components/AppModals.tsx');
    for (const view of ['PdfToolboxView', 'DocToolsView', 'HistoryView']) {
      expect(main).toContain(`React.lazy(() => import('./${view}'))`);
    }
    expect(modals).toContain("React.lazy(() => import('./PreviewModal'))");
    expect(app).toContain('<MainContent');
    expect(app).toContain('<AppModals');
    expect(main + modals).toContain('React.Suspense');
  });
});
