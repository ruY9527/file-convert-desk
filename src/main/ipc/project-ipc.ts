/**
 * 项目级「一键构建」领域 IPC（v3.0 阶段 2）。
 * 将需要构建的文件统一提交共享 JobQueue，成功项更新指纹，返回构建摘要。
 */
import { app, dialog, ipcMain } from 'electron';
import * as fs from 'fs';
import {
  ConversionProject, PROJECT_FILE_EXT, computeFingerprint, deleteProject,
  exportProjectFile, loadProjects, parseImportedProject, planProjectBuild,
  resolveProjectOptions, summarizeBuild, upsertProject
} from '../project-store';
import { listPresets } from '../preset-store';
import { IpcContext } from './context';
import { assertNonEmptyString, assertObject } from './validate';

/**
 * 执行项目增量/全量构建（IPC 与 v3.7 本地 API POST /api/v1/projects/:id/run 共用）。
 * 统一提交共享 JobQueue，成功项更新指纹并持久化，返回构建摘要与最新项目。
 */
export async function runProjectBuild(
  ctx: IpcContext,
  userDataDir: string,
  id: string,
  forceFullRerun: boolean = false
): Promise<{ summary: ReturnType<typeof summarizeBuild>; project: ConversionProject }> {
  const projectId = assertNonEmptyString(id, '项目 ID');
  const projects = loadProjects(userDataDir);
  const project = projects.find(p => p.id === projectId);
  if (!project) throw new Error('项目不存在');
  const options = resolveProjectOptions(project, listPresets(userDataDir));
  const plan = planProjectBuild(project, forceFullRerun === true);
  const jobs = plan.toBuild.map(inputPath => ({
    inputPath,
    done: ctx.jobQueue.submit({ source: 'project', inputPath, options }).done
  }));
  const results = await Promise.all(jobs.map(async job => {
    try {
      const r = await job.done;
      return { inputPath: job.inputPath, success: r.success, outputPath: r.outputPath, error: r.error };
    } catch (error) {
      return { inputPath: job.inputPath, success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }));
  const summary = summarizeBuild(plan, results);
  const fingerprints = { ...project.fileFingerprints };
  for (const r of results) {
    if (r.success && r.outputPath) {
      const fp = computeFingerprint(r.inputPath);
      if (fp) fingerprints[r.inputPath] = { ...fp, outputPath: r.outputPath };
    }
  }
  const updated: ConversionProject = {
    ...project,
    fileFingerprints: fingerprints,
    lastBuiltAt: new Date().toISOString()
  };
  const saved = upsertProject(userDataDir, updated);
  return {
    summary,
    project: saved.find(p => p.id === updated.id) || updated
  };
}

export function registerProjectIpc(ctx: IpcContext): void {
  const userData = () => app.getPath('userData');

  ipcMain.handle('project-list', async (): Promise<ConversionProject[]> => loadProjects(userData()));

  ipcMain.handle('project-save', async (_event, data: unknown): Promise<ConversionProject[]> => {
    assertObject(data, '项目配置');
    return upsertProject(userData(), data);
  });

  ipcMain.handle('project-delete', async (_event, id: string): Promise<ConversionProject[]> => {
    return deleteProject(userData(), assertNonEmptyString(id, '项目 ID'));
  });

  ipcMain.handle('project-export', async (_event, id: string): Promise<string | undefined> => {
    const project = loadProjects(userData()).find(p => p.id === assertNonEmptyString(id, '项目 ID'));
    if (!project) return undefined;
    const win = ctx.getMainWindow();
    const res = win
      ? await dialog.showSaveDialog(win, {
        title: '导出项目配置',
        defaultPath: `${project.name.replace(/[\\/:*?"<>|]/g, '_')}${PROJECT_FILE_EXT}`,
        filters: [{ name: 'FCD Project', extensions: ['json'] }]
      })
      : await dialog.showSaveDialog({
        title: '导出项目配置',
        defaultPath: `${project.name.replace(/[\\/:*?"<>|]/g, '_')}${PROJECT_FILE_EXT}`,
        filters: [{ name: 'FCD Project', extensions: ['json'] }]
      });
    if (res.canceled || !res.filePath) return undefined;
    fs.writeFileSync(res.filePath, exportProjectFile(project), 'utf-8');
    return res.filePath;
  });

  ipcMain.handle('project-import', async (): Promise<ConversionProject[] | undefined> => {
    const win = ctx.getMainWindow();
    const res = win
      ? await dialog.showOpenDialog(win, {
        title: '导入项目配置',
        properties: ['openFile'],
        filters: [{ name: 'FCD Project', extensions: ['json'] }]
      })
      : await dialog.showOpenDialog({
        title: '导入项目配置',
        properties: ['openFile'],
        filters: [{ name: 'FCD Project', extensions: ['json'] }]
      });
    if (res.canceled || !res.filePaths[0]) return undefined;
    let text: string;
    try {
      text = fs.readFileSync(res.filePaths[0], 'utf-8');
    } catch {
      return undefined;
    }
    const existing = loadProjects(userData());
    const project = parseImportedProject(text, new Set(existing.map(p => p.id)));
    if (!project) return undefined;
    return upsertProject(userData(), { ...project, id: project.id });
  });

  /** 执行项目增量构建：统一提交共享 JobQueue，返回转换/跳过/失败摘要 */
  ipcMain.handle('project-build', async (
    _event, id: string, forceFullRerun: boolean = false
  ): Promise<{ summary: ReturnType<typeof summarizeBuild>; project: ConversionProject }> => {
    return runProjectBuild(ctx, userData(), id, forceFullRerun === true);
  });
}
