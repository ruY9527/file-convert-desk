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
import type { ConversionPreset } from '../types';

export const BUNDLE_SCHEMA_VERSION = 1;
export const BUNDLE_EXT = '.fcd-bundle.json';

export interface WorkspaceBundle {
  app: 'file-convert-desk';
  kind: 'workspace-bundle';
  schemaVersion: number;
  exportedAt: string;
  presets: ConversionPreset[];
  pdfRecipes: PdfPipelineRecipe[];
  workflows: ConversionWorkflow[];
}

export function exportWorkspaceBundle(userDataDir: string, outputPath: string): WorkspaceBundle {
  const bundle: WorkspaceBundle = stripSecrets({
    app: 'file-convert-desk',
    kind: 'workspace-bundle',
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    presets: listPresets(userDataDir),
    pdfRecipes: loadPdfRecipes(userDataDir),
    workflows: loadWorkflows(userDataDir)
  });
  const full = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(bundle, null, 2), 'utf-8');
  return bundle;
}

export function importWorkspaceBundle(
  userDataDir: string,
  bundlePath: string
): { importedPresets: number; importedRecipes: number; importedWorkflows: number } {
  if (!fs.existsSync(bundlePath)) throw new Error('找不到团队规范包文件');
  const raw = JSON.parse(fs.readFileSync(bundlePath, 'utf-8')) as Partial<WorkspaceBundle>;
  if (raw?.app !== 'file-convert-desk' || raw?.kind !== 'workspace-bundle') {
    throw new Error('无效的团队规范包格式');
  }
  const clean = stripSecrets(raw);

  let importedPresets = 0;
  if (Array.isArray(clean.presets)) {
    for (const p of clean.presets) {
      if (p && p.id && p.name && p.targetFormat) {
        savePreset(userDataDir, p);
        importedPresets += 1;
      }
    }
  }

  let importedRecipes = 0;
  if (Array.isArray(clean.pdfRecipes)) {
    for (const r of clean.pdfRecipes) {
      if (r && r.name && Array.isArray(r.steps)) {
        upsertPdfRecipe(userDataDir, r);
        importedRecipes += 1;
      }
    }
  }

  let importedWorkflows = 0;
  if (Array.isArray(clean.workflows)) {
    for (const w of clean.workflows) {
      if (w && w.name && w.presetId) {
        upsertWorkflow(userDataDir, w);
        importedWorkflows += 1;
      }
    }
  }

  return { importedPresets, importedRecipes, importedWorkflows };
}
