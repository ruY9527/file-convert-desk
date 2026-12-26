import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DEFAULT_SETTINGS, SystemPaths } from '../src/types';
import { resolveOutputDirFromMode } from '../src/converter/output-path';
import { computeAppDatasDir, isDirWritable, probeAppDatas, getSystemPathsWithDatas } from '../src/main/app-datas';
import { loadSettings, normalizeSettings, saveSettings, getSettingsPath } from '../src/main/settings-store';
import { getMissingKeys, LOCALES, translate } from '../src/i18n';

const READ = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

describe('v3.2 阶段 1：默认保存目录 datas 与只读降级', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-datas-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  test('OutputMode 新增 app-datas 且为默认，SystemPaths 含 appDatas / appDatasWritable', () => {
    expect(DEFAULT_SETTINGS.outputMode).toBe('app-datas');
    const paths: SystemPaths = {
      downloads: '/downloads', desktop: '/desktop', userData: '/ud',
      appDatas: '/app/datas', appDatasWritable: true
    };
    expect(paths.appDatas).toBe('/app/datas');
  });

  test('computeAppDatasDir：打包后取 exe 同级 datas，开发模式取 cwd/datas', () => {
    expect(computeAppDatasDir(true, '/opt/MyApp/file-convert-desk.exe', '/anywhere'))
      .toBe(path.join('/opt/MyApp', 'datas'));
    expect(computeAppDatasDir(false, '/opt/MyApp/app.exe', '/work/project'))
      .toBe(path.join('/work/project', 'datas'));
  });

  test('isDirWritable：目录不存在时自动创建，探针文件随即清理', () => {
    const dir = path.join(tmp, 'datas');
    expect(fs.existsSync(dir)).toBe(false);
    expect(isDirWritable(dir)).toBe(true);
    expect(fs.statSync(dir).isDirectory()).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  test('isDirWritable：只读/写入失败时返回 false（平滑降级前提）', () => {
    const failFs = {
      mkdirSync: jest.fn(),
      accessSync: jest.fn(),
      writeFileSync: () => { throw new Error('EACCES: permission denied'); },
      unlinkSync: jest.fn(),
      constants: fs.constants
    };
    expect(isDirWritable(path.join(tmp, 'readonly'), failFs as any)).toBe(false);
  });

  test('probeAppDatas 与 getSystemPathsWithDatas 返回可写性标记', () => {
    const info = probeAppDatas(false, '/unused/exe', tmp);
    expect(info.appDatas).toBe(path.join(tmp, 'datas'));
    expect(info.appDatasWritable).toBe(true);
    const paths = getSystemPathsWithDatas('/dl', '/dt', '/ud', info);
    expect(paths.appDatasWritable).toBe(true);
    expect(paths.appDatas).toBe(path.join(tmp, 'datas'));
  });

  test('resolveOutputDirFromMode：app-datas 可写用 datas，不可写降级 downloads', () => {
    const paths = {
      downloads: '/downloads', desktop: '/desktop',
      appDatas: '/app/datas', appDatasWritable: true, customOutputDir: '/custom'
    };
    expect(resolveOutputDirFromMode('app-datas', paths)).toBe('/app/datas');
    expect(resolveOutputDirFromMode('app-datas', { ...paths, appDatasWritable: false })).toBe('/downloads');
    expect(resolveOutputDirFromMode('same-dir', paths)).toBeUndefined();
    expect(resolveOutputDirFromMode('downloads', paths)).toBe('/downloads');
    expect(resolveOutputDirFromMode('desktop', paths)).toBe('/desktop');
    expect(resolveOutputDirFromMode('custom', paths)).toBe('/custom');
    expect(resolveOutputDirFromMode(undefined, { ...paths, appDatasWritable: false })).toBe('/downloads');
  });

  test('旧配置兼容：显式 downloads/desktop 保持不变，非法值回退 app-datas', () => {
    expect(normalizeSettings({ outputMode: 'downloads' }).outputMode).toBe('downloads');
    expect(normalizeSettings({ outputMode: 'desktop' }).outputMode).toBe('desktop');
    expect(normalizeSettings({ outputMode: 'same-dir' }).outputMode).toBe('same-dir');
    expect(normalizeSettings({ outputMode: 'custom', customOutputDir: '/my/out' }).outputMode).toBe('custom');
    expect(normalizeSettings({ outputMode: 'illegal-mode' }).outputMode).toBe('app-datas');
    expect(loadSettings(tmp).outputMode).toBe('app-datas');
    saveSettings(tmp, { outputMode: 'app-datas' });
    expect(JSON.parse(fs.readFileSync(getSettingsPath(tmp), 'utf-8')).outputMode).toBe('app-datas');
  });
});

describe('v3.2 阶段 2 / 3 / 4：设置页、PDF 工具箱骨架与原生菜单栏', () => {
  test('四语言包完整且包含 datas 与工具面板新增键，无重复「保存到哪里：」前缀', () => {
    for (const locale of LOCALES) {
      expect(getMissingKeys(locale.value)).toEqual([]);
      expect(translate(locale.value, 'outputAppDatas')).toBeTruthy();
      expect(translate(locale.value, 'outputAppDatasFallbackHint')).toBeTruthy();
      expect(translate(locale.value, 'currentPathLabel')).toBeTruthy();
      expect(translate(locale.value, 'openShort')).toBeTruthy();
      expect(translate(locale.value, 'toolGoToSplit')).toBeTruthy();
      expect(translate(locale.value, 'toolDescMerge')).toBeTruthy();
      expect(translate(locale.value, 'toolDescOutline')).toBeTruthy();
    }
    const settings = READ('src/renderer/components/ConversionSettings.tsx');
    expect(settings).not.toContain("`${t('saveLocation')}：");
    expect(settings).toContain('path-chip');
    expect(settings).toContain('outputAppDatasFallbackHint');
    expect(settings).toContain("t('openShort')");
  });

  test('ToolPanelShell 存在且全部 12 个 PDF 子面板统一接入', () => {
    expect(READ('src/renderer/components/pdf-tools/ToolPanelShell.tsx')).toContain('tool-action-bar');
    const panels = [
      'MergePanel', 'SplitPanel', 'OutlineSplitPanel', 'WatermarkPanel',
      'MetadataPanel', 'ToImagesPanel', 'ImagesToPdfPanel', 'CompressPanel',
      'SecurityPanel', 'PageNumbersPanel', 'NUpPanel', 'PipelinePanel'
    ];
    for (const panel of panels) {
      const src = READ(`src/renderer/components/pdf-tools/${panel}.tsx`);
      expect(src).toContain('ToolPanelShell');
      expect(src).toMatch(/desc=\{t\('(toolDesc|pdf)/);
      expect(src).toContain('className="btn btn-primary"');
    }
  });

  test('MergePanel 按钮不再零间距贴死，使用统一步骤列表与底部操作栏', () => {
    const src = READ('src/renderer/components/pdf-tools/MergePanel.tsx');
    expect(src).toContain('actions={(');
    expect(src).toContain('ToolFileList');
    expect(src).toContain("t('toolSelectedCount'");
  });

  test('OutlineSplitPanel 未选文件时不渲染报错文案，仅在 outlineNoBookmarks 时展示并附跳转按钮', () => {
    const src = READ('src/renderer/components/pdf-tools/OutlineSplitPanel.tsx');
    expect(src.indexOf("t('pdfOutlineEmpty')")).toBeGreaterThan(src.indexOf('{outlineNoBookmarks &&'));
    expect(src).toContain('{outlineNoBookmarks &&');
    expect(src).toContain("t('toolGoToSplit')");
    const host = READ('src/renderer/components/PdfToolboxView.tsx') + '\n' + READ('src/renderer/components/pdf-tools/usePdfToolboxState.ts');
    expect(host).toContain('setOutlineNoBookmarks(true)');
    expect(host).toContain('clearOutlineNotice');
    expect(host).toContain('goToSplit');
  });

  test('FilePickerRow 为浅底/虚线选择卡，含未选引导与已选图标/路径/更换/清除', () => {
    const src = READ('src/renderer/components/pdf-tools/FilePickerRow.tsx');
    expect(src).toContain('tool-picker-card');
    expect(src).toContain('tool-picker-empty');
    expect(src).toContain('tool-picker-icon');
    expect(src).toContain('tool-picker-path');
    expect(src).toContain("t('toolReplace')");
    expect(src).toContain("t('toolClear')");
  });

  test('Windows/Linux 主窗口隐藏默认英文原生菜单栏', () => {
    const src = READ('src/main/index.ts');
    expect(src).toContain("autoHideMenuBar: process.platform !== 'darwin'");
  });

  test('统一样式存在：按钮组 gap 8px、底部操作栏 gap 10px、无 alert/confirm/prompt', () => {
    const css = ['base.css', 'layout.css', 'components.css', 'tools.css', 'modals.css']
      .map(f => READ(`src/renderer/styles/${f}`)).join('\n');
    expect(css).toContain('.path-chip');
    expect(css).toContain('.tool-panel');
    expect(css).toContain('.tool-picker-card');
    expect(css).toContain('.tool-action-bar');
    expect(css).toContain('.tool-notice-warning');
    expect(css).toMatch(/\.tool-action-bar-right\s*\{[^}]*gap:\s*10px/);
    expect(css).toMatch(/\.tool-picker-actions\s*\{[^}]*gap:\s*8px/);
    const panels = fs.readdirSync(path.join(process.cwd(), 'src/renderer/components/pdf-tools'))
      .filter(name => name.endsWith('.tsx'));
    for (const name of panels) {
      const src = READ(`src/renderer/components/pdf-tools/${name}`);
      expect(src).not.toMatch(/window\.(alert|confirm|prompt)\s*\(/);
    }
  });
});
