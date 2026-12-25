/**
 * PDF 工具箱流水线（v2.2 阶段 3）与 v3.4 阶段 2 可编排 Recipe 引擎。
 * 安全铁律：
 * - 密码字段绝不写入 Recipe JSON、日志或诊断包（序列化时强制 stripSecrets）；
 * - 含 encrypt 步骤的 Recipe 每次执行时必须由用户输入本次密码；
 * - 中间临时文件写入独立临时目录，无论成功失败都在 finally 彻底清理。
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EncryptPdfOptions, PdfWatermarkOptions } from '../types';
import {
  addPageNumbersToPdf, addWatermark, detectBlankPages, encryptPdf, mergePdfs,
  organizePdf, stripPdfMetadata
} from '../converter/pdf-tools';
import { compressPdf } from '../converter/pdf-compressor';
import { normalizePdfPages, PdfNormalizeOptions, STANDARD_PAGE_SIZES, StandardPageSize } from '../converter/pdf-page-box';
import { renderWatermarkPng } from './watermark-renderer';
import { stripSecrets } from './backup-service';

export interface PdfPipelineOptions {
  inputPaths: string[];
  outputPath: string;
  watermark?: PdfWatermarkOptions;
  encryptPassword?: string;
  encryptOptions?: EncryptPdfOptions;
}

export interface PdfPipelineResult {
  outputPath: string;
  steps: string[];
}

/** 兼容 v2.2 的固定三步流水线 */
export async function runPdfPipeline(options: PdfPipelineOptions): Promise<PdfPipelineResult> {
  if (!Array.isArray(options.inputPaths) || options.inputPaths.length < 2) {
    throw new Error('请至少选择两个 PDF 文件');
  }
  if (!options.outputPath) throw new Error('缺少输出路径');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-pipeline-'));
  const steps: string[] = [];
  try {
    const mergedPath = path.join(tmpDir, 'merged.pdf');
    await mergePdfs(options.inputPaths, mergedPath);
    steps.push('merge');

    let current = mergedPath;
    if (options.watermark && options.watermark.text.trim()) {
      const watermarkedPath = path.join(tmpDir, 'watermarked.pdf');
      await addWatermark(current, watermarkedPath, options.watermark, renderWatermarkPng);
      current = watermarkedPath;
      steps.push('watermark');
    }

    if (options.encryptPassword && options.encryptPassword.trim()) {
      await encryptPdf(current, options.outputPath, options.encryptPassword, options.encryptOptions);
      steps.push('encrypt');
    } else {
      fs.copyFileSync(current, options.outputPath);
    }
    return { outputPath: options.outputPath, steps };
  } finally {
    // 清理所有中间临时文件，绝不残留带水印的明文 PDF
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/* ========== v3.4 阶段 2：可编排、可保存的 PDF Recipe ========== */

export const PDF_RECIPE_STEP_TYPES = [
  'merge', 'remove-blank-pages', 'compress', 'page-numbers',
  'watermark', 'strip-metadata', 'normalize-page-size', 'encrypt'
] as const;
export type PdfPipelineStepType = typeof PDF_RECIPE_STEP_TYPES[number];

export interface PdfPipelineStep {
  type: PdfPipelineStepType;
  enabled: boolean;
  params?: Record<string, unknown>;
}

export interface PdfPipelineRecipe {
  id: string;
  name: string;
  steps: PdfPipelineStep[];
  createdAt: string;
  updatedAt: string;
}

const MAX_RECIPES = 50;

export function getPdfRecipesPath(userDataDir: string): string {
  return path.join(userDataDir, 'pdf-recipes.json');
}

/** 严格剥离任意敏感字段（password / passwd / secret / token / apiKey） */
export function sanitizeRecipeParams(params: unknown): Record<string, unknown> | undefined {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return undefined;
  const clean = stripSecrets(params) as Record<string, unknown>;
  return Object.keys(clean).length > 0 ? clean : undefined;
}

/** 序列化 Recipe 前强制 stripSecrets，确保任何密码绝不落盘 */
export function serializePdfPipelineRecipe(recipe: PdfPipelineRecipe): PdfPipelineRecipe {
  return {
    id: recipe.id,
    name: recipe.name.slice(0, 80),
    steps: recipe.steps.map(step => ({
      type: step.type,
      enabled: step.enabled === true,
      ...(sanitizeRecipeParams(step.params) ? { params: sanitizeRecipeParams(step.params) } : {})
    })),
    createdAt: recipe.createdAt,
    updatedAt: recipe.updatedAt
  };
}

export function normalizePdfPipelineRecipe(raw: unknown): PdfPipelineRecipe | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  if (typeof src.name !== 'string' || !src.name.trim()) return null;
  const steps = Array.isArray(src.steps)
    ? src.steps
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
      .filter(s => PDF_RECIPE_STEP_TYPES.includes(s.type as PdfPipelineStepType))
      .slice(0, 20)
      .map(s => ({
        type: s.type as PdfPipelineStepType,
        enabled: s.enabled !== false,
        ...(sanitizeRecipeParams(s.params) ? { params: sanitizeRecipeParams(s.params) } : {})
      }))
    : [];
  const now = new Date().toISOString();
  return serializePdfPipelineRecipe({
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim().slice(0, 80) : `recipe-${Date.now()}`,
    name: src.name.trim().slice(0, 80),
    steps,
    createdAt: typeof src.createdAt === 'string' ? src.createdAt : now,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : now
  });
}

export function loadPdfRecipes(userDataDir: string): PdfPipelineRecipe[] {
  try {
    const file = getPdfRecipesPath(userDataDir);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const list = Array.isArray(parsed) ? parsed : parsed?.recipes;
    if (!Array.isArray(list)) return [];
    return list.map(normalizePdfPipelineRecipe).filter((r): r is PdfPipelineRecipe => !!r).slice(0, MAX_RECIPES);
  } catch {
    return [];
  }
}

export function savePdfRecipes(userDataDir: string, recipes: PdfPipelineRecipe[]): PdfPipelineRecipe[] {
  const clean = recipes.map(normalizePdfPipelineRecipe).filter((r): r is PdfPipelineRecipe => !!r).slice(0, MAX_RECIPES);
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(getPdfRecipesPath(userDataDir), JSON.stringify({
    schemaVersion: 1,
    recipes: clean.map(serializePdfPipelineRecipe)
  }, null, 2), 'utf-8');
  return clean;
}

export function upsertPdfRecipe(userDataDir: string, data: unknown): PdfPipelineRecipe[] {
  const recipe = normalizePdfPipelineRecipe(data);
  if (!recipe) throw new Error('Recipe 名称不合法');
  const list = loadPdfRecipes(userDataDir);
  const idx = list.findIndex(r => r.id === recipe.id);
  const now = new Date().toISOString();
  const entry = serializePdfPipelineRecipe({
    ...recipe,
    createdAt: idx >= 0 ? list[idx].createdAt : now,
    updatedAt: now
  });
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  return savePdfRecipes(userDataDir, list);
}

export function deletePdfRecipe(userDataDir: string, id: string): PdfPipelineRecipe[] {
  return savePdfRecipes(userDataDir, loadPdfRecipes(userDataDir).filter(r => r.id !== id));
}

export interface RunPdfRecipeOptions {
  inputPaths: string[];
  outputPath: string;
  recipe: PdfPipelineRecipe;
  /** 运行时密码：仅在 encrypt 步骤启用时必填，绝不写入 Recipe 或日志 */
  password?: string;
  /** 可选注入水印 PNG 渲染器（便于无头测试） */
  renderPng?: (text: string, options: PdfWatermarkOptions) => Promise<Buffer>;
}

/**
 * 按 Recipe 步骤顺序执行；所有中间文件写入临时目录并在 finally 清理。
 * 密码仅存在于内存参数，绝不序列化或写入日志。
 */
export async function runPdfRecipe(options: RunPdfRecipeOptions): Promise<PdfPipelineResult> {
  const { inputPaths, outputPath, recipe } = options;
  if (!Array.isArray(inputPaths) || inputPaths.length === 0) throw new Error('请至少选择一个 PDF 文件');
  if (!outputPath) throw new Error('缺少输出路径');
  const enabled = recipe.steps.filter(s => s.enabled);
  if (enabled.length === 0) throw new Error('请至少勾选一个步骤');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-recipe-'));
  const steps: string[] = [];
  let counter = 0;
  const nextTemp = () => path.join(tmpDir, `step-${++counter}.pdf`);
  try {
    let current = '';
    // 合并步骤需要全部输入；若未勾选合并，则以首个文件为流水线输入
    if (enabled.some(s => s.type === 'merge')) {
      current = nextTemp();
      await mergePdfs(inputPaths, current);
      steps.push('merge');
    } else {
      current = inputPaths[0];
    }

    for (const step of enabled) {
      const params = step.params || {};
      switch (step.type) {
        case 'merge':
          break; // 已在开头处理
        case 'remove-blank-pages': {
          const blank = await detectBlankPages(current);
          if (blank.length > 0) {
            const { PDFDocument } = await import('pdf-lib');
            const doc = await PDFDocument.load(fs.readFileSync(current));
            const keep = doc.getPageIndices().filter(i => !blank.includes(i + 1));
            if (keep.length === 0) throw new Error('所有页面均为空白页，无法删除');
            const out = nextTemp();
            current = await organizePdf(current, out, keep.map(i => ({ sourceIndex: i, rotation: 0 })));
          }
          steps.push('remove-blank-pages');
          break;
        }
        case 'compress': {
          const preset = params.preset === 'light' || params.preset === 'extreme' ? params.preset : 'balanced';
          const out = nextTemp();
          await compressPdf({ inputPath: current, outputPath: out, preset });
          current = out;
          steps.push('compress');
          break;
        }
        case 'page-numbers': {
          const out = nextTemp();
          await addPageNumbersToPdf(current, out, {
            position: params.position === 'bottom-right' || params.position === 'top-right' ? params.position : 'bottom-center',
            format: params.format === '1 / N' || params.format === 'Page 1' ? params.format : '1',
            skipFirstPage: params.skipFirstPage === true
          });
          current = out;
          steps.push('page-numbers');
          break;
        }
        case 'watermark': {
          const text = typeof params.text === 'string' ? params.text.trim() : '';
          if (text) {
            const out = nextTemp();
            const watermark: PdfWatermarkOptions = {
              text,
              fontSize: typeof params.fontSize === 'number' ? params.fontSize : 36,
              opacity: typeof params.opacity === 'number' ? params.opacity : 0.25,
              color: typeof params.color === 'string' ? params.color : '#808080',
              rotate: typeof params.rotate === 'number' ? params.rotate : 30,
              layout: params.layout === 'tile' ? 'tile' : 'center'
            };
            await addWatermark(current, out, watermark, options.renderPng || renderWatermarkPng);
            current = out;
          }
          steps.push('watermark');
          break;
        }
        case 'strip-metadata': {
          const out = nextTemp();
          await stripPdfMetadata(current, out);
          current = out;
          steps.push('strip-metadata');
          break;
        }
        case 'normalize-page-size': {
          const out = nextTemp();
          const normalizeOptions: PdfNormalizeOptions = {};
          if (typeof params.targetSize === 'string' && params.targetSize in STANDARD_PAGE_SIZES) {
            normalizeOptions.targetSize = params.targetSize as StandardPageSize;
          }
          if (params.autoOrientation === true) normalizeOptions.autoOrientation = true;
          const crop = params.crop;
          if (crop && typeof crop === 'object' && !Array.isArray(crop)) {
            const c = crop as Record<string, unknown>;
            const applyTo = c.applyTo === 'odd' || c.applyTo === 'even' || c.applyTo === 'ranges' ? c.applyTo : 'all';
            normalizeOptions.crop = {
              unit: c.unit === 'percent' ? 'percent' : 'mm',
              top: Number(c.top) || 0,
              right: Number(c.right) || 0,
              bottom: Number(c.bottom) || 0,
              left: Number(c.left) || 0,
              applyTo,
              pageRanges: typeof c.pageRanges === 'string' ? c.pageRanges : undefined
            };
          }
          await normalizePdfPages(current, out, normalizeOptions);
          current = out;
          steps.push('normalize-page-size');
          break;
        }
        case 'encrypt': {
          const password = options.password;
          if (!password || !password.trim()) throw new Error('该 Recipe 含加密步骤，请输入本次执行的 PDF 打开密码');
          await encryptPdf(current, outputPath, password);
          steps.push('encrypt');
          return { outputPath, steps };
        }
      }
    }
    fs.copyFileSync(current, outputPath);
    return { outputPath, steps };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
