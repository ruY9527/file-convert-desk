/**
 * v3.0 阶段 2：项目级「一键构建」工作区存储与增量指纹逻辑。
 * - 存储：userData/projects.json（schemaVersion: 1），支持单个项目 .fcd-project.json 导入导出
 * - 增量判定纯函数：基于 mtimeMs + size + 目标文件存在性，供 IPC 编排与单元测试复用
 */
import * as fs from 'fs';
import * as path from 'path';
import { ConversionOptions, ConversionPreset, FileFormat } from '../types';
import { scanFolder } from './folder-scanner';

export const PROJECT_SCHEMA_VERSION = 1;
export const PROJECT_FILE_EXT = '.fcd-project.json';
const MAX_PROJECTS = 100;
const MAX_SOURCES_PER_PROJECT = 100;
const MAX_FINGERPRINTS = 2000;

export interface FileFingerprint {
  mtimeMs: number;
  size: number;
  outputPath: string;
}

export interface ConversionProject {
  id: string;
  name: string;
  description?: string;
  sources: string[];
  outputDir: string;
  presetId: string;
  incremental: boolean;
  lastBuiltAt?: string;
  fileFingerprints: Record<string, FileFingerprint>;
}

export interface ProjectBuildPlan {
  /** 需要提交至共享 JobQueue 的源文件 */
  toBuild: string[];
  /** 指纹一致且目标仍存在的跳过文件 */
  skipped: string[];
  /** 不可读取或不存在、无法纳入构建的文件 */
  missing: string[];
}

export interface ProjectBuildSummary {
  converted: number;
  skipped: number;
  failed: number;
  failedPaths: { inputPath: string; error: string }[];
  outputs: string[];
}

export function getProjectsPath(userDataDir: string): string {
  return path.join(userDataDir, 'projects.json');
}

/** 容错归一化单条项目；返回 null 表示不合法 */
export function normalizeProject(raw: unknown): ConversionProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  if (typeof src.name !== 'string' || !src.name.trim()) return null;
  if (typeof src.outputDir !== 'string' || !src.outputDir.trim()) return null;
  const sources = Array.isArray(src.sources)
    ? Array.from(new Set(src.sources.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map(s => s.trim()))).slice(0, MAX_SOURCES_PER_PROJECT)
    : [];
  const fingerprints: Record<string, FileFingerprint> = {};
  if (src.fileFingerprints && typeof src.fileFingerprints === 'object' && !Array.isArray(src.fileFingerprints)) {
    for (const [filePath, fp] of Object.entries(src.fileFingerprints as Record<string, unknown>)) {
      if (Object.keys(fingerprints).length >= MAX_FINGERPRINTS) break;
      if (!fp || typeof fp !== 'object') continue;
      const candidate = fp as Record<string, unknown>;
      if (typeof candidate.mtimeMs === 'number' && Number.isFinite(candidate.mtimeMs)
        && typeof candidate.size === 'number' && Number.isFinite(candidate.size)
        && typeof candidate.outputPath === 'string' && candidate.outputPath.trim()) {
        fingerprints[filePath] = {
          mtimeMs: candidate.mtimeMs,
          size: candidate.size,
          outputPath: candidate.outputPath
        };
      }
    }
  }
  return {
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim().slice(0, 80)
      : `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: src.name.trim().slice(0, 80),
    description: typeof src.description === 'string' ? src.description.slice(0, 300) : undefined,
    sources,
    outputDir: src.outputDir.trim(),
    presetId: typeof src.presetId === 'string' && src.presetId.trim() ? src.presetId.trim() : 'academic-pdf',
    incremental: src.incremental !== false,
    lastBuiltAt: typeof src.lastBuiltAt === 'string' ? src.lastBuiltAt : undefined,
    fileFingerprints: fingerprints
  };
}

export function loadProjects(userDataDir: string): ConversionProject[] {
  try {
    const file = getProjectsPath(userDataDir);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const list = Array.isArray(parsed) ? parsed : parsed?.projects;
    if (!Array.isArray(list)) return [];
    return list.map(normalizeProject).filter((p): p is ConversionProject => !!p).slice(0, MAX_PROJECTS);
  } catch (error) {
    console.error('读取项目配置失败:', error);
    return [];
  }
}

export function saveProjects(userDataDir: string, projects: ConversionProject[]): ConversionProject[] {
  const clean = projects.map(normalizeProject).filter((p): p is ConversionProject => !!p).slice(0, MAX_PROJECTS);
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(getProjectsPath(userDataDir), JSON.stringify({
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projects: clean
  }, null, 2), 'utf-8');
  return clean;
}

export function upsertProject(userDataDir: string, data: unknown): ConversionProject[] {
  const project = normalizeProject(data);
  if (!project) throw new Error('项目名称或输出目录不合法');
  const list = loadProjects(userDataDir);
  const idx = list.findIndex(p => p.id === project.id);
  if (idx >= 0) list[idx] = project;
  else list.push(project);
  return saveProjects(userDataDir, list);
}

export function deleteProject(userDataDir: string, id: string): ConversionProject[] {
  return saveProjects(userDataDir, loadProjects(userDataDir).filter(p => p.id !== id));
}

/** 导出单个项目为 .fcd-project.json 文本 */
export function exportProjectFile(project: ConversionProject): string {
  return JSON.stringify({
    schemaVersion: PROJECT_SCHEMA_VERSION,
    kind: 'fcd-project',
    project
  }, null, 2);
}

/** 导入单个项目文本，返回归一化后的项目或 null；ID 冲突时自动换新 ID */
export function parseImportedProject(json: string, existingIds: Set<string>): ConversionProject | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const raw = (parsed && typeof parsed === 'object' && (parsed as Record<string, unknown>).project)
    ? (parsed as Record<string, unknown>).project
    : parsed;
  const project = normalizeProject(raw);
  if (!project) return null;
  if (existingIds.has(project.id)) {
    project.id = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
  return project;
}

/** 计算单个文件的指纹（mtimeMs + size） */
export function computeFingerprint(filePath: string): FileFingerprint | null {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    return { mtimeMs: stat.mtimeMs, size: stat.size, outputPath: '' };
  } catch {
    return null;
  }
}

/** 判断文件相对上次成功指纹是否未变动，且目标文件仍然存在 */
export function isFingerprintUnchanged(
  filePath: string,
  previous: FileFingerprint | undefined,
  fileExists: (target: string) => boolean = p => fs.existsSync(p)
): boolean {
  if (!previous || !previous.outputPath) return false;
  const current = computeFingerprint(filePath);
  if (!current) return false;
  return current.mtimeMs === previous.mtimeMs
    && current.size === previous.size
    && fileExists(previous.outputPath);
}

/** 展开项目 sources 下的所有受支持文件（复用 scanFolder） */
export function expandProjectSources(project: ConversionProject): string[] {
  const found = new Set<string>();
  for (const source of project.sources) {
    try {
      const scan = scanFolder(source);
      for (const file of scan.files) found.add(file);
    } catch {
      // 忽略失效路径，交由 missing 统计
    }
  }
  return Array.from(found);
}

/**
 * 纯函数：规划一次项目构建。
 * incremental === true 且 !forceFullRerun 时，指纹未变且目标存在的文件计入 skipped。
 */
export function planProjectBuild(
  project: ConversionProject,
  forceFullRerun: boolean,
  fileExists: (target: string) => boolean = p => fs.existsSync(p)
): ProjectBuildPlan {
  const allFiles = expandProjectSources(project);
  const plan: ProjectBuildPlan = { toBuild: [], skipped: [], missing: [] };
  for (const filePath of allFiles) {
    if (!computeFingerprint(filePath)) {
      plan.missing.push(filePath);
      continue;
    }
    if (project.incremental && !forceFullRerun
      && isFingerprintUnchanged(filePath, project.fileFingerprints[filePath], fileExists)) {
      plan.skipped.push(filePath);
    } else {
      plan.toBuild.push(filePath);
    }
  }
  return plan;
}

/** 根据项目 presetId 解析转换选项；确保输出稳定落在项目 outputDir 且可覆盖重建 */
export function resolveProjectOptions(
  project: ConversionProject,
  presets: ConversionPreset[]
): ConversionOptions {
  const preset = presets.find(p => p.id === project.presetId);
  const targetFormat: FileFormat = preset?.targetFormat ?? 'docx';
  return {
    ...(preset?.options || {}),
    targetFormat,
    outputDir: project.outputDir,
    conflictStrategy: 'overwrite-confirm',
    allowOverwrite: true
  };
}

/** 汇总一次构建的转换/跳过/失败计数 */
export function summarizeBuild(
  plan: ProjectBuildPlan,
  results: { inputPath: string; success: boolean; outputPath?: string; error?: string }[]
): ProjectBuildSummary {
  const summary: ProjectBuildSummary = {
    converted: 0,
    skipped: plan.skipped.length,
    failed: plan.missing.length,
    failedPaths: plan.missing.map(inputPath => ({ inputPath, error: '源文件不存在或不可读' })),
    outputs: []
  };
  for (const r of results) {
    if (r.success && r.outputPath) {
      summary.converted += 1;
      summary.outputs.push(r.outputPath);
    } else {
      summary.failed += 1;
      summary.failedPaths.push({ inputPath: r.inputPath, error: r.error || '转换失败' });
    }
  }
  return summary;
}
