/**
 * v3.8 阶段 3：跨阶段工作流（Workflow Chain）存储与执行辅助。
 * 持久化至 userData/workflows.json，纳入配置备份并强制剥离敏感字段。
 * 串联 3 个阶段：1. 格式转换（预设） → 2. 可选 PDF Recipe → 3. 可选 .sha256 存证校验文件。
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { stripSecrets } from './backup-service';
import { FileConverter } from '../converter';
import { listPresets } from './preset-store';
import { loadPdfRecipes, runPdfRecipe } from './pdf-pipeline';

export const WORKFLOW_FILE = 'workflows.json';
export const WORKFLOW_EXT = '.fcd-workflow.json';
export const WORKFLOW_SCHEMA_VERSION = 2;
const MAX_WORKFLOWS = 100;

export type WorkflowStepKind = 'convert' | 'pdf-recipe' | 'preflight' | 'sha256';

export interface WorkflowStep {
  id: string;
  kind: WorkflowStepKind;
  enabled: boolean;
  refId?: string;
}

export interface ConversionWorkflow {
  id: string;
  name: string;
  description?: string;
  schemaVersion?: number;
  presetId: string;
  pdfRecipeId?: string;
  generateSha256?: boolean;
  steps?: WorkflowStep[];
  updatedAt: string;
}

export interface WorkflowRunResult {
  workflowId: string;
  workflowName: string;
  converted: string[];
  recipeOutput?: string;
  checksumFiles: string[];
  errors: string[];
}

export function getWorkflowsPath(userDataDir: string): string {
  return path.join(userDataDir, WORKFLOW_FILE);
}

export function normalizeWorkflow(raw: unknown): ConversionWorkflow | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  if (typeof src.name !== 'string' || !src.name.trim()) return null;
  if (typeof src.presetId !== 'string' || !src.presetId.trim()) return null;
  const presetId = src.presetId.trim().slice(0, 80);
  const pdfRecipeId = typeof src.pdfRecipeId === 'string' && src.pdfRecipeId.trim()
    ? src.pdfRecipeId.trim().slice(0, 80)
    : undefined;
  const generateSha256 = src.generateSha256 === true;

  // v4.0 Workflow Studio v2：支持多节点 steps[]，无 steps 时从 v1 字段自动合成（100% 向下兼容）
  let steps: WorkflowStep[];
  if (Array.isArray(src.steps) && src.steps.length > 0) {
    steps = src.steps
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
      .map((s, idx) => ({
        id: typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 60) : `step-${idx + 1}`,
        kind: (['convert', 'pdf-recipe', 'preflight', 'sha256'].includes(String(s.kind)) ? s.kind : 'convert') as WorkflowStepKind,
        enabled: s.enabled !== false,
        refId: typeof s.refId === 'string' && s.refId.trim() ? s.refId.trim().slice(0, 80) : undefined
      }));
  } else {
    steps = [{ id: 'step-convert', kind: 'convert', enabled: true, refId: presetId }];
    if (pdfRecipeId) steps.push({ id: 'step-recipe', kind: 'pdf-recipe', enabled: true, refId: pdfRecipeId });
    if (generateSha256) steps.push({ id: 'step-sha256', kind: 'sha256', enabled: true });
  }

  return {
    id: typeof src.id === 'string' && src.id.trim()
      ? src.id.trim().slice(0, 80)
      : `wf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: src.name.trim().slice(0, 80),
    description: typeof src.description === 'string' ? src.description.slice(0, 240) : undefined,
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    presetId,
    pdfRecipeId,
    generateSha256,
    steps,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : new Date().toISOString()
  };
}

export function loadWorkflows(userDataDir: string): ConversionWorkflow[] {
  try {
    const file = getWorkflowsPath(userDataDir);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeWorkflow).filter((w): w is ConversionWorkflow => w !== null).slice(0, MAX_WORKFLOWS);
  } catch {
    return [];
  }
}

export function saveWorkflows(userDataDir: string, workflows: ConversionWorkflow[]): ConversionWorkflow[] {
  const safe = workflows.map(w => stripSecrets(w)).slice(0, MAX_WORKFLOWS);
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(getWorkflowsPath(userDataDir), JSON.stringify(safe, null, 2), 'utf-8');
  return safe;
}

export function upsertWorkflow(userDataDir: string, raw: unknown): ConversionWorkflow[] {
  const wf = normalizeWorkflow(raw);
  if (!wf) throw new Error('工作流名称与预设不能为空');
  wf.updatedAt = new Date().toISOString();
  const list = loadWorkflows(userDataDir);
  const idx = list.findIndex(item => item.id === wf.id);
  if (idx >= 0) list[idx] = wf;
  else list.unshift(wf);
  return saveWorkflows(userDataDir, list);
}

export function deleteWorkflow(userDataDir: string, id: string): ConversionWorkflow[] {
  const list = loadWorkflows(userDataDir).filter(item => item.id !== id);
  return saveWorkflows(userDataDir, list);
}

function writeSha256Sidecar(filePath: string): string {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  const sidecar = `${filePath}.sha256`;
  fs.writeFileSync(sidecar, `${hash}  ${path.basename(filePath)}\n`, 'utf-8');
  return sidecar;
}

/** 执行跨阶段工作流：转换 → 可选 PDF Recipe → 可选 SHA-256 存证 */
export async function executeWorkflow(options: {
  userDataDir: string;
  workflowIdOrName: string;
  inputPaths: string[];
  outputDir: string;
  converter?: FileConverter;
}): Promise<WorkflowRunResult> {
  const workflows = loadWorkflows(options.userDataDir);
  const wf = workflows.find(w => w.id === options.workflowIdOrName || w.name === options.workflowIdOrName);
  if (!wf) throw new Error(`找不到工作流：${options.workflowIdOrName}`);

  const preset = listPresets(options.userDataDir).find(p => p.id === wf.presetId);
  if (!preset) throw new Error(`工作流绑定的预设不存在：${wf.presetId}`);

  const outputDir = path.resolve(options.outputDir);
  fs.mkdirSync(outputDir, { recursive: true });
  const converter = options.converter || new FileConverter();
  const converted: string[] = [];
  const errors: string[] = [];
  const checksumFiles: string[] = [];

  for (const inputPath of options.inputPaths) {
    try {
      const res = await converter.convert(inputPath, {
        ...preset.options,
        targetFormat: preset.targetFormat,
        outputDir
      });
      if (res.success && res.outputPath) converted.push(res.outputPath);
      else errors.push(`${path.basename(inputPath)}: ${res.error || '转换失败'}`);
    } catch (err) {
      errors.push(`${path.basename(inputPath)}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let recipeOutput: string | undefined;
  const pdfOutputs = converted.filter(p => p.toLowerCase().endsWith('.pdf'));
  if (wf.pdfRecipeId && pdfOutputs.length > 0) {
    const recipe = loadPdfRecipes(options.userDataDir).find(r => r.id === wf.pdfRecipeId);
    if (recipe) {
      const outPdf = path.join(outputDir, `${wf.name.replace(/[\\/:*?"<>|]/g, '_')}-workflow.pdf`);
      try {
        const res = await runPdfRecipe({ inputPaths: pdfOutputs, outputPath: outPdf, recipe });
        recipeOutput = res.outputPath;
      } catch (err) {
        errors.push(`PDF Recipe: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (wf.generateSha256) {
    const targets = recipeOutput ? [recipeOutput] : converted;
    for (const file of targets) {
      try {
        checksumFiles.push(writeSha256Sidecar(file));
      } catch (err) {
        errors.push(`SHA256 ${path.basename(file)}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return {
    workflowId: wf.id,
    workflowName: wf.name,
    converted,
    recipeOutput,
    checksumFiles,
    errors
  };
}
