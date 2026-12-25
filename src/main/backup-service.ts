/**
 * 配置一键备份与恢复（v2.2 阶段 4；v3.7 阶段 4 升级至 schemaVersion 3）。
 * 导出 settings.json + presets.json + pdf-recipes.json + projects.json + plugin-configs.json 为 .zip，
 * 强制剔除 apiKeyEncrypted 等密钥字段；导入兼容 v2 备份包（缺失的新文件直接跳过），恢复前先备份当前配置为 *.bak。
 */
import * as fs from 'fs';
import * as path from 'path';
import { AppSettings, DEFAULT_SETTINGS } from '../types';
import { normalizeSettings, CURRENT_SCHEMA_VERSION } from './settings-store';
import { getPresetsPath } from './preset-store';
import { getPdfRecipesPath } from './pdf-pipeline';
import { getProjectsPath } from './project-store';
import { getPluginConfigsPath } from './plugin-loader';
import { getWorkflowsPath } from './workflow-store';

export const BACKUP_SCHEMA_VERSION = 3;
/** 仍然向下兼容的最老备份版本（v3 仅新增 projects.json 与 plugin-configs.json，缺失时跳过） */
export const BACKUP_COMPAT_MIN_VERSION = 2;
/** 备份包内的可选扩展配置文件（v3 新增，v2 备份缺失不报错） */
const EXTRA_BACKUP_FILES = [
  { name: 'projects.json', resolve: getProjectsPath, label: '项目配置' },
  { name: 'plugin-configs.json', resolve: getPluginConfigsPath, label: '插件配置' },
  { name: 'workflows.json', resolve: getWorkflowsPath, label: '工作流配置' }
] as const;

export interface BackupManifest {
  app: 'file-convert-desk';
  schemaVersion: number;
  exportedAt: string;
  files: string[];
}

/** 判断字段名是否为敏感密钥（覆盖大小写与常见变体） */
function isSecretKey(key: string): boolean {
  return /(?:api[_-]?key|password|passwd|secret|token)/i.test(key);
}

/** 递归剔除所有密钥字段，返回深拷贝 */
export function stripSecrets<T>(value: T): T {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
        if (isSecretKey(key)) continue;
        out[key] = visit(val);
      }
      return out;
    }
    return node;
  };
  return visit(value) as T;
}

/** 导出配置备份 zip；强制剥离密钥字段 */
export async function exportBackup(userDataDir: string, zipPath: string, now: Date = new Date()): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const files: string[] = [];

  const settingsFile = path.join(userDataDir, 'settings.json');
  if (fs.existsSync(settingsFile)) {
    const settings = stripSecrets(JSON.parse(fs.readFileSync(settingsFile, 'utf-8')));
    zip.file('settings.json', JSON.stringify(settings, null, 2));
    files.push('settings.json');
  }

  const presetsFile = getPresetsPath(userDataDir);
  if (fs.existsSync(presetsFile)) {
    const presets = stripSecrets(JSON.parse(fs.readFileSync(presetsFile, 'utf-8')));
    zip.file('presets.json', JSON.stringify(presets, null, 2));
    files.push('presets.json');
  }

  const recipesFile = getPdfRecipesPath(userDataDir);
  if (fs.existsSync(recipesFile)) {
    const recipes = stripSecrets(JSON.parse(fs.readFileSync(recipesFile, 'utf-8')));
    zip.file('pdf-recipes.json', JSON.stringify(recipes, null, 2));
    files.push('pdf-recipes.json');
  }

  // v3.7 阶段 4：纳入项目工作区与插件配置（同样强制剔除密钥字段）
  for (const extra of EXTRA_BACKUP_FILES) {
    const sourcePath = extra.resolve(userDataDir);
    if (!fs.existsSync(sourcePath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(sourcePath, 'utf-8'));
      zip.file(extra.name, JSON.stringify(stripSecrets(parsed), null, 2));
      files.push(extra.name);
    } catch {
      // 损坏的配置不阻塞其它文件导出
      console.error(`导出备份时跳过无法解析的 ${extra.name}`);
    }
  }

  const manifest: BackupManifest = {
    app: 'file-convert-desk',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    files
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));
  return zipPath;
}

export interface BackupImportResult {
  ok: boolean;
  error?: string;
  settings?: AppSettings;
  presets?: unknown;
  /** v3.7：恢复的项目配置（projects.json）与插件配置（plugin-configs.json），v2 备份包中不存在 */
  projects?: unknown;
  pluginConfigs?: unknown;
  /** v4.4：恢复的工作流配置（workflows.json） */
  workflows?: unknown;
  backedUpFiles: string[];
}

/** 校验备份内容并恢复；恢复前备份当前文件为 *.bak */
export async function importBackup(userDataDir: string, zipContent: Buffer): Promise<BackupImportResult> {
  const JSZip = (await import('jszip')).default;
  let zip: any;
  try {
    zip = await JSZip.loadAsync(zipContent);
  } catch {
    return { ok: false, error: '备份文件不是有效的 ZIP 格式', backedUpFiles: [] };
  }

  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) return { ok: false, error: '备份缺少 manifest.json', backedUpFiles: [] };
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(await manifestFile.async('string'));
  } catch {
    return { ok: false, error: 'manifest.json 无法解析', backedUpFiles: [] };
  }
  const manifestVersion = manifest.schemaVersion;
  if (manifest.app !== 'file-convert-desk'
    || typeof manifestVersion !== 'number'
    || manifestVersion < BACKUP_COMPAT_MIN_VERSION
    || manifestVersion > BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: '备份版本不兼容或不是本应用备份', backedUpFiles: [] };
  }

  const settingsFile = zip.file('settings.json');
  let nextSettings: AppSettings | undefined;
  if (settingsFile) {
    let raw: unknown;
    try {
      raw = JSON.parse(await settingsFile.async('string'));
    } catch {
      return { ok: false, error: 'settings.json 无法解析', backedUpFiles: [] };
    }
    const version = (raw as { schemaVersion?: unknown })?.schemaVersion;
    if (typeof version !== 'number' || version > CURRENT_SCHEMA_VERSION) {
      return { ok: false, error: 'settings.json 的 schemaVersion 不受支持', backedUpFiles: [] };
    }
    nextSettings = normalizeSettings(stripSecrets(raw));
  }

  const presetsFile = zip.file('presets.json');
  let nextPresets: unknown;
  if (presetsFile) {
    try {
      nextPresets = stripSecrets(JSON.parse(await presetsFile.async('string')));
    } catch {
      return { ok: false, error: 'presets.json 无法解析', backedUpFiles: [] };
    }
  }

  const recipesFile = zip.file('pdf-recipes.json');
  let nextRecipes: unknown;
  if (recipesFile) {
    try {
      nextRecipes = stripSecrets(JSON.parse(await recipesFile.async('string')));
    } catch {
      return { ok: false, error: 'pdf-recipes.json 无法解析', backedUpFiles: [] };
    }
  }

  const nextExtra: Record<string, unknown> = {};
  for (const extra of EXTRA_BACKUP_FILES) {
    const entry = zip.file(extra.name);
    if (!entry) continue; // v2 备份包不含这些文件，跳过不报错
    try {
      nextExtra[extra.name] = stripSecrets(JSON.parse(await entry.async('string')));
    } catch {
      return { ok: false, error: `${extra.name} 无法解析`, backedUpFiles: [] };
    }
  }
  const nextProjects = nextExtra['projects.json'];
  const nextPluginConfigs = nextExtra['plugin-configs.json'];
  const nextWorkflows = nextExtra['workflows.json'];

  if (!nextSettings && !nextPresets && !nextRecipes
    && nextProjects === undefined && nextPluginConfigs === undefined && nextWorkflows === undefined) {
    return { ok: false, error: '备份中没有可恢复的配置', backedUpFiles: [] };
  }

  const backedUpFiles: string[] = [];
  const backupCurrent = (target: string) => {
    if (!fs.existsSync(target)) return;
    const bak = `${target}.bak`;
    fs.copyFileSync(target, bak);
    backedUpFiles.push(bak);
  };

  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    if (nextSettings) {
      backupCurrent(path.join(userDataDir, 'settings.json'));
      fs.writeFileSync(path.join(userDataDir, 'settings.json'), JSON.stringify(nextSettings, null, 2), 'utf-8');
    }
    if (nextPresets) {
      backupCurrent(getPresetsPath(userDataDir));
      fs.writeFileSync(getPresetsPath(userDataDir), JSON.stringify(nextPresets, null, 2), 'utf-8');
    }
    if (nextRecipes) {
      backupCurrent(getPdfRecipesPath(userDataDir));
      fs.writeFileSync(getPdfRecipesPath(userDataDir), JSON.stringify(nextRecipes, null, 2), 'utf-8');
    }
    if (nextProjects !== undefined) {
      backupCurrent(getProjectsPath(userDataDir));
      fs.writeFileSync(getProjectsPath(userDataDir), JSON.stringify(nextProjects, null, 2), 'utf-8');
    }
    if (nextPluginConfigs !== undefined) {
      backupCurrent(getPluginConfigsPath(userDataDir));
      fs.writeFileSync(getPluginConfigsPath(userDataDir), JSON.stringify(nextPluginConfigs, null, 2), 'utf-8');
    }
    if (nextWorkflows !== undefined) {
      backupCurrent(getWorkflowsPath(userDataDir));
      fs.writeFileSync(getWorkflowsPath(userDataDir), JSON.stringify(nextWorkflows, null, 2), 'utf-8');
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '恢复失败', backedUpFiles };
  }

  return {
    ok: true,
    settings: nextSettings || { ...DEFAULT_SETTINGS },
    presets: nextPresets,
    projects: nextProjects,
    pluginConfigs: nextPluginConfigs,
    workflows: nextWorkflows,
    backedUpFiles
  };
}
