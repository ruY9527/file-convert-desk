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
import { applyPreflightSafeFixes, PreflightProfileId, runPreflightAudit, PreflightReport } from '../converter/preflight-audit';
import { buildDeliveryPackage } from '../converter/delivery-packager';

export const WORKFLOW_FILE = 'workflows.json';
export const WORKFLOW_EXT = '.fcd-workflow.json';
export const WORKFLOW_SCHEMA_VERSION = 2;
const MAX_WORKFLOWS = 100;

export type WorkflowStepKind = 'convert' | 'pdf-recipe' | 'preflight' | 'preflight-fix' | 'delivery-package' | 'sha256';
export type WorkflowPreflightPolicy = 'warn-only' | 'block-on-high';

export interface WorkflowStep {
  id: string;
  kind: WorkflowStepKind;
  enabled: boolean;
  refId?: string;
  preflightPolicy?: WorkflowPreflightPolicy;
  preflightProfile?: PreflightProfileId;
}

export interface WorkflowStepResult {
  stepId: string;
  kind: WorkflowStepKind;
  status: 'completed' | 'skipped' | 'blocked' | 'failed';
  durationMs: number;
  summary: string;
  outputs?: string[];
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
  deliveryZipPath?: string;
  checksumFiles: string[];
  preflightReport?: PreflightReport;
  stepResults: WorkflowStepResult[];
  blocked?: boolean;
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
        kind: (['convert', 'pdf-recipe', 'preflight', 'preflight-fix', 'delivery-package', 'sha256'].includes(String(s.kind)) ? s.kind : 'convert') as WorkflowStepKind,
        enabled: s.enabled !== false,
        refId: typeof s.refId === 'string' && s.refId.trim() ? s.refId.trim().slice(0, 80) : undefined,
        preflightPolicy: s.preflightPolicy === 'block-on-high' ? 'block-on-high' : (s.kind === 'preflight' ? 'warn-only' : undefined),
        preflightProfile: (['general', 'legal', 'finance', 'dev-secrets'].includes(String(s.preflightProfile))
          ? s.preflightProfile
          : (s.kind === 'preflight' ? 'general' : undefined)) as PreflightProfileId | undefined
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

/** v4.5：导出单条工作流为 .fcd-workflow.json（强制剥离敏感字段） */
export function exportSingleWorkflow(userDataDir: string, idOrName: string, outputPath: string): ConversionWorkflow {
  const wf = loadWorkflows(userDataDir).find(w => w.id === idOrName || w.name === idOrName);
  if (!wf) throw new Error(`找不到工作流：${idOrName}`);
  const safe = stripSecrets(wf);
  const full = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify({
    app: 'file-convert-desk',
    kind: 'workflow',
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    workflow: safe
  }, null, 2), 'utf-8');
  return safe;
}

/** v4.5：导入单条 .fcd-workflow.json 工作流（强制 stripSecrets 与规范化校验） */
export function importSingleWorkflow(userDataDir: string, filePath: string): ConversionWorkflow {
  if (!fs.existsSync(filePath)) throw new Error('找不到工作流文件');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
  const candidate = (raw && raw.kind === 'workflow' && raw.workflow) ? raw.workflow : raw;
  const clean = stripSecrets(candidate);
  const wf = normalizeWorkflow(clean);
  if (!wf) throw new Error('无效的工作流文件格式');
  upsertWorkflow(userDataDir, wf);
  return wf;
}

function writeSha256Sidecar(filePath: string): string {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  const sidecar = `${filePath}.sha256`;
  fs.writeFileSync(sidecar, `${hash}  ${path.basename(filePath)}\n`, 'utf-8');
  return sidecar;
}

/** 执行跨阶段工作流：按 steps[] 实际顺序与启停状态执行，支持 preflight 门禁阻断 */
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

  const steps: WorkflowStep[] = (wf.steps && wf.steps.length > 0)
    ? wf.steps
    : [
        { id: 'step-convert', kind: 'convert', enabled: true, refId: wf.presetId },
        ...(wf.pdfRecipeId ? [{ id: 'step-recipe', kind: 'pdf-recipe' as const, enabled: true, refId: wf.pdfRecipeId }] : []),
        ...(wf.generateSha256 ? [{ id: 'step-sha256', kind: 'sha256' as const, enabled: true }] : [])
      ];

  const outputDir = path.resolve(options.outputDir);
  fs.mkdirSync(outputDir, { recursive: true });
  const converter = options.converter || new FileConverter();
  const presets = listPresets(options.userDataDir);
  const recipes = loadPdfRecipes(options.userDataDir);

  const converted: string[] = [];
  const errors: string[] = [];
  const checksumFiles: string[] = [];
  const stepResults: WorkflowStepResult[] = [];
  let recipeOutput: string | undefined;
  let deliveryZipPath: string | undefined;
  let preflightReport: PreflightReport | undefined;
  let blocked = false;
  let currentFiles: string[] = options.inputPaths.map(p => path.resolve(p));

  for (const step of steps) {
    if (!step.enabled) {
      stepResults.push({
        stepId: step.id,
        kind: step.kind,
        status: 'skipped',
        durationMs: 0,
        summary: '节点已禁用，跳过执行'
      });
      continue;
    }

    const startedAt = Date.now();
    if (step.kind === 'convert') {
      const targetPresetId = step.refId || wf.presetId;
      const preset = presets.find(p => p.id === targetPresetId);
      if (!preset) {
        const msg = `工作流绑定的预设不存在：${targetPresetId}`;
        errors.push(msg);
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'failed',
          durationMs: Date.now() - startedAt,
          summary: msg
        });
        continue;
      }

      const stepOutputs: string[] = [];
      for (const inputPath of currentFiles) {
        try {
          const res = await converter.convert(inputPath, {
            ...preset.options,
            targetFormat: preset.targetFormat,
            outputDir
          });
          if (res.success && res.outputPath) {
            stepOutputs.push(res.outputPath);
            converted.push(res.outputPath);
          } else {
            errors.push(`${path.basename(inputPath)}: ${res.error || '转换失败'}`);
          }
        } catch (err) {
          errors.push(`${path.basename(inputPath)}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (stepOutputs.length > 0) currentFiles = stepOutputs;
      stepResults.push({
        stepId: step.id,
        kind: step.kind,
        status: stepOutputs.length > 0 || currentFiles.length === 0 ? 'completed' : 'failed',
        durationMs: Date.now() - startedAt,
        summary: `转换成功 ${stepOutputs.length} 个文件（预设：${preset.name}）`,
        outputs: stepOutputs
      });
      continue;
    }

    if (step.kind === 'pdf-recipe') {
      const targetRecipeId = step.refId || wf.pdfRecipeId;
      const pdfTargets = currentFiles.filter(p => p.toLowerCase().endsWith('.pdf') && fs.existsSync(p));
      if (!targetRecipeId || pdfTargets.length === 0) {
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'skipped',
          durationMs: Date.now() - startedAt,
          summary: !targetRecipeId ? '未绑定 PDF Recipe，跳过' : '当前无 PDF 输入文件，跳过'
        });
        continue;
      }
      const recipe = recipes.find(r => r.id === targetRecipeId);
      if (!recipe) {
        const msg = `PDF Recipe 不存在：${targetRecipeId}`;
        errors.push(msg);
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'failed',
          durationMs: Date.now() - startedAt,
          summary: msg
        });
        continue;
      }
      const outPdf = path.join(outputDir, `${wf.name.replace(/[\\/:*?"<>|]/g, '_')}-workflow.pdf`);
      try {
        const res = await runPdfRecipe({ inputPaths: pdfTargets, outputPath: outPdf, recipe });
        recipeOutput = res.outputPath;
        currentFiles = [res.outputPath];
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'completed',
          durationMs: Date.now() - startedAt,
          summary: `PDF Recipe 完成：${path.basename(res.outputPath)}`,
          outputs: [res.outputPath]
        });
      } catch (err) {
        const msg = `PDF Recipe: ${err instanceof Error ? err.message : String(err)}`;
        errors.push(msg);
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'failed',
          durationMs: Date.now() - startedAt,
          summary: msg
        });
      }
      continue;
    }

    if (step.kind === 'preflight') {
      try {
        const report = await runPreflightAudit(currentFiles, { profile: step.preflightProfile || 'general' });
        preflightReport = report;
        const policy: WorkflowPreflightPolicy = step.preflightPolicy === 'block-on-high' ? 'block-on-high' : 'warn-only';
        if (policy === 'block-on-high' && report.highCount > 0) {
          blocked = true;
          const msg = `合规体检发现 ${report.highCount} 项高风险问题，已阻断后续步骤`;
          errors.push(msg);
          stepResults.push({
            stepId: step.id,
            kind: step.kind,
            status: 'blocked',
            durationMs: Date.now() - startedAt,
            summary: msg
          });
          break;
        }
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'completed',
          durationMs: Date.now() - startedAt,
          summary: `体检完成：高 ${report.highCount} / 中 ${report.mediumCount} / 低 ${report.lowCount}`
        });
      } catch (err) {
        const msg = `合规体检失败：${err instanceof Error ? err.message : String(err)}`;
        errors.push(msg);
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'failed',
          durationMs: Date.now() - startedAt,
          summary: msg
        });
      }
      continue;
    }

    if (step.kind === 'preflight-fix') {
      try {
        const sanitizedDir = path.join(outputDir, '_sanitized');
        const fixRes = await applyPreflightSafeFixes(currentFiles, sanitizedDir);
        const fixedPaths = fixRes.fixedFiles;
        if (fixedPaths.length > 0) {
          const byBase = new Map(fixRes.actions.map(a => [a.fileName, a.outputPath]));
          currentFiles = currentFiles.map(p => byBase.get(path.basename(p)) || p);
        }
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'completed',
          durationMs: Date.now() - startedAt,
          summary: `安全净化副本：修复 ${fixedPaths.length} 个，跳过 ${fixRes.skippedFiles.length} 个`,
          outputs: fixedPaths
        });
      } catch (err) {
        const msg = `安全净化失败：${err instanceof Error ? err.message : String(err)}`;
        errors.push(msg);
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'failed',
          durationMs: Date.now() - startedAt,
          summary: msg
        });
      }
      continue;
    }

    if (step.kind === 'delivery-package') {
      try {
        const safeName = wf.name.replace(/[\\/:*?"<>|]/g, '_') || wf.id;
        const zipPath = path.join(outputDir, `${safeName}-delivery.zip`);
        const existingFiles = currentFiles.filter(p => fs.existsSync(p));
        if (existingFiles.length === 0) {
          stepResults.push({
            stepId: step.id,
            kind: step.kind,
            status: 'skipped',
            durationMs: Date.now() - startedAt,
            summary: '无可用产物，跳过交付封包'
          });
          continue;
        }
        const packRes = await buildDeliveryPackage({
          inputPaths: existingFiles,
          outputZipPath: zipPath,
          packageName: wf.name,
          includePreflightReport: true
        });
        deliveryZipPath = packRes.outputZipPath;
        currentFiles = [packRes.outputZipPath];
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'completed',
          durationMs: Date.now() - startedAt,
          summary: `交付封包完成：${path.basename(packRes.outputZipPath)}（${packRes.manifest.fileCount} 文件）`,
          outputs: [packRes.outputZipPath]
        });
      } catch (err) {
        const msg = `交付封包失败：${err instanceof Error ? err.message : String(err)}`;
        errors.push(msg);
        stepResults.push({
          stepId: step.id,
          kind: step.kind,
          status: 'failed',
          durationMs: Date.now() - startedAt,
          summary: msg
        });
      }
      continue;
    }

    if (step.kind === 'sha256') {
      const stepChecksums: string[] = [];
      for (const file of currentFiles) {
        if (!fs.existsSync(file)) continue;
        try {
          const sidecar = writeSha256Sidecar(file);
          checksumFiles.push(sidecar);
          stepChecksums.push(sidecar);
        } catch (err) {
          errors.push(`SHA256 ${path.basename(file)}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      stepResults.push({
        stepId: step.id,
        kind: step.kind,
        status: stepChecksums.length > 0 || currentFiles.length === 0 ? 'completed' : 'failed',
        durationMs: Date.now() - startedAt,
        summary: `生成 ${stepChecksums.length} 个 .sha256 校验文件`,
        outputs: stepChecksums
      });
    }
  }

  return {
    workflowId: wf.id,
    workflowName: wf.name,
    converted,
    recipeOutput,
    deliveryZipPath,
    checksumFiles,
    preflightReport,
    stepResults,
    blocked,
    errors
  };
}
