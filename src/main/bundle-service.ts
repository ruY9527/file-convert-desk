/**
 * v4.0 阶段 3：团队级只读规范包（.fcd-bundle.json）导入与导出。
 * 包含：自定义预设 + PDF Recipe + 跨阶段工作流；强制执行 stripSecrets 绝不携带任何密钥或密码。
 */
import * as fs from 'fs';
import * as path from 'path';
import { stripSecrets } from './backup-service';
import { listPresets, savePreset } from './preset-store';
import { loadPdfRecipes, upsertPdfRecipe, PdfPipelineRecipe } from './pdf-pipeline';
import { loadWorkflows, upsertWorkflow, ConversionWorkflow } from './workflow-store';
import { loadSettings, saveSettings } from './settings-store';
import type { ConversionPreset } from '../types';

export const BUNDLE_SCHEMA_VERSION = 2;
export const BUNDLE_EXT = '.fcd-bundle.json';

export type BundleConflictPolicy = 'overwrite' | 'skip' | 'rename';

export interface WorkspaceBundle {
  app: 'file-convert-desk';
  kind: 'workspace-bundle';
  schemaVersion: number;
  exportedAt: string;
  presets: ConversionPreset[];
  pdfRecipes: PdfPipelineRecipe[];
  workflows: ConversionWorkflow[];
  /** v4.4：可选携带团队统一的自定义快捷键映射 */
  customShortcuts?: Record<string, string>;
  /** v5.3：可选携带工具箱常用星标置顶 */
  pinnedTools?: { pdf?: string[]; docs?: string[] };
}

export interface BundleImportPreview {
  schemaVersion: number;
  newPresets: string[];
  conflictPresets: string[];
  newRecipes: string[];
  conflictRecipes: string[];
  newWorkflows: string[];
  conflictWorkflows: string[];
}

function readAndValidateBundle(bundlePath: string): WorkspaceBundle {
  if (!fs.existsSync(bundlePath)) throw new Error('找不到团队规范包文件');
  const raw = JSON.parse(fs.readFileSync(bundlePath, 'utf-8')) as Partial<WorkspaceBundle>;
  if (raw?.app !== 'file-convert-desk' || raw?.kind !== 'workspace-bundle') {
    throw new Error('无效的团队规范包格式');
  }
  if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > BUNDLE_SCHEMA_VERSION) {
    throw new Error(`规范包版本过新（v${raw.schemaVersion}），当前仅支持 <= v${BUNDLE_SCHEMA_VERSION}`);
  }
  return stripSecrets(raw) as WorkspaceBundle;
}

/** 预览导入规范包的新增与冲突项（Dry-Run，不修改本地配置） */
export function previewWorkspaceBundle(userDataDir: string, bundlePath: string): BundleImportPreview {
  const clean = readAndValidateBundle(bundlePath);
  const existingPresetIds = new Set(listPresets(userDataDir).map(p => p.id));
  const existingRecipeIds = new Set(loadPdfRecipes(userDataDir).map(r => r.id));
  const existingWorkflowIds = new Set(loadWorkflows(userDataDir).map(w => w.id));

  const newPresets: string[] = [];
  const conflictPresets: string[] = [];
  if (Array.isArray(clean.presets)) {
    for (const p of clean.presets) {
      if (!p || !p.id || !p.name) continue;
      if (existingPresetIds.has(p.id)) conflictPresets.push(p.name);
      else newPresets.push(p.name);
    }
  }

  const newRecipes: string[] = [];
  const conflictRecipes: string[] = [];
  if (Array.isArray(clean.pdfRecipes)) {
    for (const r of clean.pdfRecipes) {
      if (!r || !r.name) continue;
      if (r.id && existingRecipeIds.has(r.id)) conflictRecipes.push(r.name);
      else newRecipes.push(r.name);
    }
  }

  const newWorkflows: string[] = [];
  const conflictWorkflows: string[] = [];
  if (Array.isArray(clean.workflows)) {
    for (const w of clean.workflows) {
      if (!w || !w.name) continue;
      if (w.id && existingWorkflowIds.has(w.id)) conflictWorkflows.push(w.name);
      else newWorkflows.push(w.name);
    }
  }

  return {
    schemaVersion: clean.schemaVersion || 1,
    newPresets,
    conflictPresets,
    newRecipes,
    conflictRecipes,
    newWorkflows,
    conflictWorkflows
  };
}

export function exportWorkspaceBundle(userDataDir: string, outputPath: string): WorkspaceBundle {
  const settings = loadSettings(userDataDir);
  const bundle: WorkspaceBundle = stripSecrets({
    app: 'file-convert-desk',
    kind: 'workspace-bundle',
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    presets: listPresets(userDataDir),
    pdfRecipes: loadPdfRecipes(userDataDir),
    workflows: loadWorkflows(userDataDir),
    ...(settings.customShortcuts ? { customShortcuts: settings.customShortcuts } : {}),
    ...(settings.pinnedTools ? { pinnedTools: settings.pinnedTools } : {})
  });
  const full = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(bundle, null, 2), 'utf-8');
  return bundle;
}

export function importWorkspaceBundle(
  userDataDir: string,
  bundlePath: string,
  options?: { conflictPolicy?: BundleConflictPolicy }
): { importedPresets: number; importedRecipes: number; importedWorkflows: number; skippedConflicts: number } {
  const clean = readAndValidateBundle(bundlePath);
  const policy: BundleConflictPolicy = options?.conflictPolicy || 'overwrite';
  const existingPresetIds = new Set(listPresets(userDataDir).map(p => p.id));
  const existingRecipeIds = new Set(loadPdfRecipes(userDataDir).map(r => r.id));
  const existingWorkflowIds = new Set(loadWorkflows(userDataDir).map(w => w.id));

  let importedPresets = 0;
  let skippedConflicts = 0;
  if (Array.isArray(clean.presets)) {
    for (const p of clean.presets) {
      if (p && p.id && p.name && p.targetFormat) {
        if (existingPresetIds.has(p.id)) {
          if (policy === 'skip') { skippedConflicts += 1; continue; }
          if (policy === 'rename') {
            savePreset(userDataDir, { ...p, id: `${p.id}-imported-${Date.now()}`, name: `${p.name} (导入)` });
            importedPresets += 1;
            continue;
          }
        }
        savePreset(userDataDir, p);
        importedPresets += 1;
      }
    }
  }

  let importedRecipes = 0;
  if (Array.isArray(clean.pdfRecipes)) {
    for (const r of clean.pdfRecipes) {
      if (r && r.name && Array.isArray(r.steps)) {
        if (r.id && existingRecipeIds.has(r.id)) {
          if (policy === 'skip') { skippedConflicts += 1; continue; }
          if (policy === 'rename') {
            upsertPdfRecipe(userDataDir, { ...r, id: `${r.id}-imported-${Date.now()}`, name: `${r.name} (导入)` });
            importedRecipes += 1;
            continue;
          }
        }
        upsertPdfRecipe(userDataDir, r);
        importedRecipes += 1;
      }
    }
  }

  let importedWorkflows = 0;
  if (Array.isArray(clean.workflows)) {
    for (const w of clean.workflows) {
      if (w && w.name && w.presetId) {
        if (w.id && existingWorkflowIds.has(w.id)) {
          if (policy === 'skip') { skippedConflicts += 1; continue; }
          if (policy === 'rename') {
            upsertWorkflow(userDataDir, { ...w, id: `${w.id}-imported-${Date.now()}`, name: `${w.name} (导入)` });
            importedWorkflows += 1;
            continue;
          }
        }
        upsertWorkflow(userDataDir, w);
        importedWorkflows += 1;
      }
    }
  }

  if (clean.customShortcuts && typeof clean.customShortcuts === 'object' && !Array.isArray(clean.customShortcuts)) {
    const current = loadSettings(userDataDir);
    saveSettings(userDataDir, {
      ...current,
      customShortcuts: {
        ...(current.customShortcuts || {}),
        ...clean.customShortcuts
      }
    });
  }

  if (clean.pinnedTools && typeof clean.pinnedTools === 'object') {
    const current = loadSettings(userDataDir);
    const mergeUnique = (a?: string[], b?: string[]): string[] =>
      Array.from(new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].filter(x => typeof x === 'string')));
    saveSettings(userDataDir, {
      ...current,
      pinnedTools: {
        pdf: mergeUnique(current.pinnedTools?.pdf, clean.pinnedTools.pdf),
        docs: mergeUnique(current.pinnedTools?.docs, clean.pinnedTools.docs)
      }
    });
  }

  return { importedPresets, importedRecipes, importedWorkflows, skippedConflicts };
}
