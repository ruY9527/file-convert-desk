/**
 * v5.3 阶段 1：自动化与合规治理 CLI 子命令处理器（project / workflow / preflight / bundle / presets）。
 */
import * as path from 'path';
import { executeWorkflow, exportSingleWorkflow, importSingleWorkflow, loadWorkflows } from '../../main/workflow-store';
import {
  applyPreflightSafeFixes,
  formatPreflightHtml,
  formatPreflightJson,
  formatPreflightMarkdown,
  PreflightProfileId,
  runPreflightAudit
} from '../../converter/preflight-audit';
import {
  BundleConflictPolicy,
  exportWorkspaceBundle,
  importWorkspaceBundle,
  previewWorkspaceBundle
} from '../../main/bundle-service';
import { listPresets } from '../../main/preset-store';
import { scanFolder } from '../../main/folder-scanner';
import { loadProjects, planProjectBuild, resolveProjectOptions, summarizeBuild } from '../../main/project-store';
import { CliContext, CliRunResult } from '../types';

export async function handleAutomationCommand(command: string, ctx: CliContext): Promise<CliRunResult | null> {
  const { userDataDir, converter, values, positionals, json, log, fail, emit } = ctx;

  if (command === 'project') {
    const action = positionals[0];
    const projects = loadProjects(userDataDir);
    if (action === 'list') {
      return emit(
        { projects },
        projects.map(p => `${p.id}\t${p.name}\t${p.outputDir}\t${p.presetId}`).join('\n') || '（暂无项目）'
      );
    }
    if (action === 'run') {
      const key = positionals[1];
      if (!key) return fail('请提供项目 ID 或名称：fcd project run <id-or-name> [--force]');
      const project = projects.find(p => p.id === key || p.name === key);
      if (!project) return fail(`找不到项目：${key}`);
      const plan = planProjectBuild(project, values.force === true);
      const presetOptions = resolveProjectOptions(project, listPresets(userDataDir));
      const results: { inputPath: string; success: boolean; outputPath?: string; error?: string }[] = [];
      for (const inputPath of plan.toBuild) {
        log(`构建：${inputPath}`);
        try {
          const result = await converter.convert(inputPath, presetOptions, progress => log(`  ${progress.progress}% ${progress.message || ''}`));
          results.push({ inputPath, success: result.success, outputPath: result.outputPath, error: result.error });
          log(result.success ? `完成：${result.outputPath}` : `失败：${result.error}`);
        } catch (error) {
          results.push({ inputPath, success: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
      const summary = summarizeBuild(plan, results);
      return {
        exitCode: summary.failed === 0 ? 0 : summary.converted === 0 ? 1 : 2,
        stdout: json ? JSON.stringify({ project, summary }) : `项目 ${project.name}：成功 ${summary.converted} / 跳过 ${summary.skipped} / 失败 ${summary.failed}`
      };
    }
    return fail('未知子命令，可用：fcd project list / run');
  }

  if (command === 'workflow') {
    const sub = positionals[0];
    if (sub === 'list') {
      const list = loadWorkflows(userDataDir);
      return emit(list, list.map(w => `${w.id}\t${w.name}\t${w.presetId}`).join('\n') || '（暂无工作流）');
    }
    if (sub === 'export') {
      const wfId = positionals[1];
      if (!wfId || !values.output) return fail('用法：fcd workflow export <id-or-name> -o <file.fcd-workflow.json> [--json]');
      const wf = exportSingleWorkflow(userDataDir, wfId, values.output);
      return emit(wf, `已导出工作流：${path.resolve(values.output)}`);
    }
    if (sub === 'import') {
      const filePath = positionals[1];
      if (!filePath) return fail('用法：fcd workflow import <file.fcd-workflow.json> [--json]');
      const wf = importSingleWorkflow(userDataDir, filePath);
      return emit(wf, `已导入工作流：${wf.name}（${wf.id}）`);
    }
    if (sub === 'run') {
      const wfId = positionals[1];
      const inputs = positionals.slice(2);
      const output = values.output;
      if (!wfId || inputs.length === 0 || !output) {
        return fail('用法：fcd workflow run <id-or-name> <files...> -o <dir> [--json]');
      }
      const result = await executeWorkflow({
        userDataDir,
        workflowIdOrName: wfId,
        inputPaths: inputs,
        outputDir: output,
        converter
      });
      return emit(result, `工作流 ${result.workflowName}：转换 ${result.converted.length}，错误 ${result.errors.length}`);
    }
    return fail('未知子命令，可用：fcd workflow list / run');
  }

  if (command === 'presets') {
    if (positionals[0] !== 'list') return fail('未知子命令，可用：fcd presets list');
    const presets = listPresets(userDataDir);
    return emit(
      presets,
      presets.map(p => `${p.id}\t${p.name}\t${p.targetFormat}`).join('\n') || '（暂无预设）'
    );
  }

  if (command === 'preflight') {
    if (positionals.length === 0) return fail('请提供待体检文件或目录路径');
    const fsMod = await import('fs');
    const targets: string[] = [];
    for (const rawPath of positionals) {
      if (fsMod.existsSync(rawPath) && fsMod.statSync(rawPath).isDirectory()) {
        const scanned = scanFolder(rawPath, 500);
        targets.push(...scanned.files);
      } else {
        targets.push(rawPath);
      }
    }
    const profileId = (['general', 'legal', 'finance', 'dev-secrets'].includes(String(values.profile))
      ? values.profile
      : 'general') as PreflightProfileId;
    const customKeywords = typeof values.keywords === 'string'
      ? values.keywords.split(/[,，]/).map(s => s.trim()).filter(Boolean)
      : [];
    const report = await runPreflightAudit(targets, { profile: profileId, customKeywords });
    if (typeof values['fix-dir'] === 'string' && values['fix-dir'].trim()) {
      const fixRes = await applyPreflightSafeFixes(targets, values['fix-dir'].trim());
      const fixExit: 0 | 1 | 2 = fixRes.errors.length > 0 && fixRes.fixedFiles.length === 0 ? 1 : 0;
      return {
        exitCode: fixExit,
        stdout: json
          ? JSON.stringify({ report, fix: fixRes })
          : `${formatPreflightMarkdown(report)}\n\n已修复 ${fixRes.fixedFiles.length} 个文件 → ${fixRes.outputDir}${fixRes.errors.length > 0 ? `\n错误：${fixRes.errors.join('；')}` : ''}`
      };
    }
    const failOn = values['fail-on'];
    const shouldFail =
      (failOn === 'high' && report.highCount > 0) ||
      (failOn === 'medium' && (report.highCount > 0 || report.mediumCount > 0));
    const fmt = values.format === 'html' ? 'html' : values.format === 'json' ? 'json' : 'md';
    const formatted = fmt === 'html'
      ? formatPreflightHtml(report)
      : fmt === 'json'
        ? formatPreflightJson(report)
        : formatPreflightMarkdown(report);
    if (values.output) {
      const out = path.resolve(values.output);
      fsMod.mkdirSync(path.dirname(out), { recursive: true });
      fsMod.writeFileSync(out, formatted, 'utf-8');
    }
    return {
      exitCode: shouldFail ? 2 : 0,
      stdout: json ? JSON.stringify(report) : formatted
    };
  }

  if (command === 'bundle') {
    const sub = positionals[0];
    const filePath = positionals[1];
    if (!filePath) return fail('用法：fcd bundle export <outPath> | import <bundlePath> [--dry-run] [--conflict overwrite|skip|rename]');
    if (sub === 'export') {
      const bundle = exportWorkspaceBundle(userDataDir, filePath);
      return emit(bundle, `已导出团队规范包：${path.resolve(filePath)}`);
    }
    if (sub === 'import') {
      if (values['dry-run']) {
        const preview = previewWorkspaceBundle(userDataDir, filePath);
        return emit(preview, `预览：新增预设 ${preview.newPresets.length} / 冲突 ${preview.conflictPresets.length}，新增 Recipe ${preview.newRecipes.length} / 冲突 ${preview.conflictRecipes.length}，新增工作流 ${preview.newWorkflows.length} / 冲突 ${preview.conflictWorkflows.length}`);
      }
      const conflictPolicy: BundleConflictPolicy =
        values.conflict === 'skip' || values.conflict === 'rename' ? values.conflict : 'overwrite';
      const res = importWorkspaceBundle(userDataDir, filePath, { conflictPolicy });
      return emit(res, `已导入：预设 ${res.importedPresets}、Recipe ${res.importedRecipes}、工作流 ${res.importedWorkflows}（跳过冲突 ${res.skippedConflicts}）`);
    }
    return fail('用法：fcd bundle export <outPath> | import <bundlePath>');
  }

  return null;
}
