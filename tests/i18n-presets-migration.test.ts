import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  CURRENT_SCHEMA_VERSION, backupLegacyFile, loadSettings, migrateSettings, needsMigration, saveSettings
} from '../src/main/settings-store';
import {
  HISTORY_SCHEMA_VERSION, loadHistory, migrateHistory, saveHistory
} from '../src/main/history-store';
import {
  BUILTIN_PRESETS, deletePreset, exportPresets, importPresets, listPresets,
  parseImportedPresets, renamePreset, savePreset, validatePreset, validatePresetOptions
} from '../src/main/preset-store';
import { detectLocale, getMissingKeys, translate } from '../src/i18n';

let workDir: string;

beforeAll(() => { workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v2-config-')); });
afterAll(() => { fs.rmSync(workDir, { recursive: true, force: true }); });

describe('schemaVersion 迁移与备份', () => {
  test('v1.x 设置迁移：保留用户已有值并补齐新字段默认值', () => {
    const raw = {
      outputMode: 'desktop',
      customOutputDir: '/my/folder',
      conflictStrategy: 'suffix-converted',
      pdfTheme: 'academic',
      pageSize: 'Letter',
      margins: 'wide',
      lastTargetFormat: 'pdf'
    };
    expect(needsMigration(raw)).toBe(true);
    const migrated = migrateSettings(raw);
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.outputMode).toBe('desktop');
    expect(migrated.customOutputDir).toBe('/my/folder');
    expect(migrated.conflictStrategy).toBe('suffix-converted');
    expect(migrated.locale).toBe('zh-CN');
    expect(migrated.defaultOrientation).toBe('portrait');
    expect(migrated.aiConfig.enabled).toBe(false);
    expect(migrated.watchFolders).toEqual([]);
  });

  test('已是 v2 的设置无需迁移', () => {
    expect(needsMigration({ schemaVersion: 2 })).toBe(false);
    expect(needsMigration({ schemaVersion: 3 })).toBe(false);
    expect(needsMigration({ schemaVersion: 1 })).toBe(true);
  });

  test('加载 v1.x settings.json 时自动备份并写入 v2 结构', () => {
    const dir = path.join(workDir, 'migrate-settings');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ outputMode: 'desktop' }), 'utf-8');
    const loaded = loadSettings(dir);
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.outputMode).toBe('desktop');
    expect(fs.existsSync(path.join(dir, 'settings.v1.bak.json'))).toBe(true);
    const written = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf-8'));
    expect(written.schemaVersion).toBe(2);
  });

  test('备份文件已存在时不覆盖', () => {
    const dir = path.join(workDir, 'backup-once');
    fs.mkdirSync(dir, { recursive: true });
    const original = path.join(dir, 'settings.json');
    const backup = path.join(dir, 'settings.v1.bak.json');
    fs.writeFileSync(original, '{"a":1}', 'utf-8');
    fs.writeFileSync(backup, 'ORIGINAL', 'utf-8');
    expect(backupLegacyFile(original, backup)).toBe(false);
    expect(fs.readFileSync(backup, 'utf-8')).toBe('ORIGINAL');
  });

  test('历史 v1.x 纯数组迁移为 v2 包装结构并备份', () => {
    const dir = path.join(workDir, 'migrate-history');
    fs.mkdirSync(dir, { recursive: true });
    const entry = {
      id: 'e1', sourcePath: '/a', sourceName: 'a.md', targetFormat: 'pdf',
      status: 'success', createdAt: new Date().toISOString()
    };
    fs.writeFileSync(path.join(dir, 'history.json'), JSON.stringify([entry]), 'utf-8');
    const loaded = loadHistory(dir);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].schemaVersion).toBe(HISTORY_SCHEMA_VERSION);
    expect(fs.existsSync(path.join(dir, 'history.v1.bak.json'))).toBe(true);
  });

  test('保存历史使用 v2 包装结构', () => {
    const dir = path.join(workDir, 'save-history');
    fs.mkdirSync(dir, { recursive: true });
    saveHistory(dir, []);
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'history.json'), 'utf-8'));
    expect(parsed.schemaVersion).toBe(2);
    expect(Array.isArray(parsed.entries)).toBe(true);
  });

  test('migrateHistory 过滤非法条目', () => {
    const result = migrateHistory([{ id: 'x' }, { id: 'ok', sourcePath: '/a', sourceName: 'a', createdAt: new Date().toISOString(), status: 'success' }]);
    expect(result).toHaveLength(1);
  });
});

describe('转换预设', () => {
  test('内置预设恰好 4 套且不可删除', () => {
    expect(BUILTIN_PRESETS).toHaveLength(4);
    expect(listPresets(workDir).filter(p => p.builtin)).toHaveLength(4);
    expect(() => deletePreset(workDir, 'academic-pdf')).toThrow();
  });

  test('字段校验：非法目标格式与注入字段被拒绝/清洗', () => {
    expect(validatePreset({ name: 'test', targetFormat: 'exe' })).toBeNull();
    expect(validatePreset({ name: '', targetFormat: 'pdf' })).toBeNull();
    const options = validatePresetOptions({ pageSize: 'A3', margins: 'normal', ocrEnabled: 'yes', onload: 'evil()' });
    expect(options.pageSize).toBeUndefined();
    expect(options.margins).toBe('normal');
    expect(options.ocrEnabled).toBeUndefined();
    expect((options as any).onload).toBeUndefined();
  });

  test('自定义预设保存、重命名、删除与导出', () => {
    const dir = path.join(workDir, 'presets');
    fs.mkdirSync(dir, { recursive: true });
    savePreset(dir, { name: '我的预设', targetFormat: 'xlsx', options: { pageOrientation: 'landscape' } });
    expect(listPresets(dir).some(p => p.name === '我的预设')).toBe(true);
    const id = listPresets(dir).find(p => p.name === '我的预设')!.id;
    renamePreset(dir, id, '新名字');
    expect(listPresets(dir).some(p => p.name === '新名字')).toBe(true);
    const json = exportPresets(dir);
    expect(JSON.parse(json).presets[0].name).toBe('新名字');
    deletePreset(dir, id);
    expect(listPresets(dir).some(p => p.id === id)).toBe(false);
  });

  test('导入 JSON：去重 ID、跳过内置与非法条目', () => {
    const result = parseImportedPresets(JSON.stringify({
      presets: [
        { id: 'x1', name: 'A', targetFormat: 'pdf' },
        { id: 'x1', name: 'B', targetFormat: 'md' },
        { id: 'academic-pdf', name: '内置', targetFormat: 'pdf', builtin: true },
        { name: 'bad', targetFormat: 'exe' }
      ]
    }), new Set(['x1']));
    expect(result.imported).toHaveLength(2);
    // 两条都与已有 x1 冲突或彼此冲突，ID 均被重新生成且互不相同
    expect(result.imported[0].id).not.toBe('x1');
    expect(result.imported[1].id).not.toBe('x1');
    expect(result.imported[0].id).not.toBe(result.imported[1].id);
    expect(result.invalid).toBe(2);
  });

  test('导入非法 JSON 返回错误计数', () => {
    const result = parseImportedPresets('not json', new Set());
    expect(result.imported).toHaveLength(0);
    expect(result.invalid).toBe(1);
  });

  test('importPresets 写盘后列表更新', () => {
    const dir = path.join(workDir, 'presets-import');
    fs.mkdirSync(dir, { recursive: true });
    const json = JSON.stringify([{ id: 'imp1', name: '导入的', targetFormat: 'docx' }]);
    const result = importPresets(dir, json);
    expect(result.imported).toHaveLength(1);
    expect(result.presets.some(p => p.id === 'imp1')).toBe(true);
  });
});

describe('i18n 四语言包完整性', () => {
  test('每种语言的 key 与 zh-CN 基准完全一致', () => {
    expect(getMissingKeys('zh-CN')).toEqual([]);
    expect(getMissingKeys('zh-TW')).toEqual([]);
    expect(getMissingKeys('en-US')).toEqual([]);
    expect(getMissingKeys('ja-JP')).toEqual([]);
  });

  test('按系统语言自动匹配', () => {
    expect(detectLocale('zh-TW')).toBe('zh-TW');
    expect(detectLocale('zh-HK')).toBe('zh-TW');
    expect(detectLocale('zh-CN')).toBe('zh-CN');
    expect(detectLocale('ja-JP')).toBe('ja-JP');
    expect(detectLocale('en-US')).toBe('en-US');
    expect(detectLocale('fr-FR')).toBe('en-US');
  });

  test('插值替换与缺失回退', () => {
    expect(translate('zh-CN', 'presetImported', { count: 3 })).toBe('已导入 3 个预设');
    expect(translate('en-US', 'batchConvert', { count: 5 })).toBe('Convert batch (5 files)');
    expect(translate('ja-JP', 'presetImported', { count: 2 })).toContain('2');
    expect(translate('en-US', 'missingKey' as any)).toBe('missingKey');
  });
});
