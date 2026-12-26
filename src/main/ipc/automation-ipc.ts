/**
 * 自动化领域 IPC：AI 辅助排版、热文件夹、定时任务与脚本钩子。
 * 同时导出启动恢复所需的 watch/scheduler 辅助函数供主入口调用。
 */
import { app, ipcMain, Notification, safeStorage } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { detectFormat } from '../../converter';
import { AiTask, ConversionOptions, ScheduledTaskRule, WatchFolderRule } from '../../types';
import { addHistory } from '../history-store';
import { loadSettings, saveSettings } from '../settings-store';
import { listPresets } from '../preset-store';
import { WatchManager, isRuleValid } from '../watch-folder';
import { SchedulerManager, isScheduleRuleValid, ScheduleTickResult } from '../scheduler';
import { executeWorkflow } from '../workflow-store';
import {
  AI_MAX_INPUT_BYTES, AI_TEXT_EXTENSIONS, isAiEnabled, requestAiCompletion, testAiConnection
} from '../ai-service';
import { logger } from '../logger';
import { IpcContext } from './context';

export const watchManager = new WatchManager();
export const scheduler = new SchedulerManager();

/** 从设置中解密 API Key；safeStorage 不可用时返回 undefined */
export function decryptApiKey(): string | undefined {
  const encrypted = loadSettings(app.getPath('userData')).aiConfig.apiKeyEncrypted;
  if (!encrypted) return undefined;
  if (!safeStorage.isEncryptionAvailable()) return undefined;
  try {
    return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
  } catch (error) {
    console.error('解密 AI 密钥失败:', error);
    return undefined;
  }
}

/** 系统通知：核心转换流程不依赖其成功 */
function notify(title: string, body: string): void {
  try {
    if (Notification.isSupported()) new Notification({ title, body }).show();
  } catch (error) {
    console.error('发送系统通知失败:', error);
  }
}

/** 热文件夹命中文件后自动转换或执行 Workflow Studio v2（写历史 + 系统通知，不弹窗阻塞） */
async function handleWatchFile(ctx: IpcContext, ruleId: string, filePath: string): Promise<void> {
  const userDataDir = app.getPath('userData');
  const settings = loadSettings(userDataDir);
  const rule = settings.watchFolders.find(item => item.id === ruleId);
  if (!rule || !rule.enabled) return;
  const startedAt = Date.now();
  const fileName = path.basename(filePath);

  if (rule.actionType === 'workflow' && rule.workflowId) {
    try {
      const wfRes = await executeWorkflow({
        userDataDir,
        workflowIdOrName: rule.workflowId,
        inputPaths: [filePath],
        outputDir: rule.outputDir,
        converter: ctx.converter
      });
      const primaryOutput = wfRes.deliveryZipPath || wfRes.recipeOutput || wfRes.converted[0];
      const ok = !wfRes.blocked && wfRes.errors.length === 0;
      addHistory(userDataDir, {
        id: `${Date.now()}-watch-wf-${Math.random().toString(36).slice(2, 8)}`,
        sourcePath: filePath,
        sourceName: fileName,
        sourceFormat: detectFormat(filePath),
        targetFormat: settings.lastTargetFormat,
        outputPath: primaryOutput,
        status: ok ? 'success' : 'error',
        error: wfRes.blocked ? '合规体检命中高危风险已阻断' : wfRes.errors.join('；') || undefined,
        duration: Date.now() - startedAt,
        createdAt: new Date().toISOString(),
        schemaVersion: 2
      });
      if (ok) {
        notify(ctx.t('watcherNotifySuccess', { name: fileName }), primaryOutput || wfRes.workflowName);
      } else {
        notify(ctx.t('watcherNotifyError', { name: fileName }), wfRes.blocked ? 'Pre-flight blocked' : (wfRes.errors[0] || ctx.t('errGeneric')));
      }
      ctx.getMainWindow()?.webContents.send('history-updated');
    } catch (error) {
      logger.error(userDataDir, `watch workflow failed: ${error instanceof Error ? error.message : String(error)}`);
      notify(ctx.t('watcherNotifyError', { name: fileName }), ctx.t('errGeneric'));
    }
    return;
  }

  const preset = listPresets(userDataDir).find(item => item.id === rule.presetId);
  const options: ConversionOptions = {
    ...(preset?.options || {}),
    targetFormat: preset?.targetFormat || settings.lastTargetFormat,
    outputDir: rule.outputDir,
    conflictStrategy: settings.conflictStrategy,
    pageSize: settings.pageSize,
    margins: settings.margins,
    pdfTheme: settings.pdfTheme,
    pageOrientation: settings.defaultOrientation
  };
  try {
    let sourceFingerprint: { mtimeMs: number; size: number } | undefined;
    try {
      const stat = fs.statSync(filePath);
      sourceFingerprint = { mtimeMs: stat.mtimeMs, size: stat.size };
    } catch { /* 源文件已被移走时仍交由队列报错 */ }
    const result = await ctx.jobQueue.submit({
      source: 'watch-folder', inputPath: filePath, options, sourceFingerprint
    }).done;
    if (result.skippedAsDuplicate) return; // 后台静默去重：不写历史、不弹通知
    addHistory(userDataDir, {
      id: `${Date.now()}-watch-${Math.random().toString(36).slice(2, 8)}`,
      sourcePath: filePath,
      sourceName: fileName,
      sourceFormat: detectFormat(filePath),
      targetFormat: options.targetFormat,
      outputPath: result.outputPath,
      status: result.success ? 'success' : 'error',
      error: result.error,
      duration: Date.now() - startedAt,
      createdAt: new Date().toISOString(),
      schemaVersion: 2,
      sourceMtimeMs: sourceFingerprint?.mtimeMs,
      sourceSize: sourceFingerprint?.size
    });
    if (result.success) {
      notify(ctx.t('watcherNotifySuccess', { name: fileName }), result.outputPath || '');
    } else {
      notify(ctx.t('watcherNotifyError', { name: fileName }), result.error || '');
    }
    ctx.getMainWindow()?.webContents.send('history-updated');
  } catch (error) {
    logger.error(userDataDir, `watch convert failed: ${error instanceof Error ? error.message : String(error)}`);
    // 系统通知仅展示面向用户的提示，不暴露堆栈或绝对路径
    notify(ctx.t('watcherNotifyError', { name: fileName }), ctx.t('errGeneric'));
  }
}

/** 按规则列表启动/停止热文件夹监听，返回实际生效的规则与错误提示 */
export function syncWatchers(
  ctx: IpcContext,
  rules: WatchFolderRule[]
): { applied: WatchFolderRule[]; errors: string[] } {
  const applied: WatchFolderRule[] = [];
  const errors: string[] = [];
  const activeIds = new Set<string>();

  for (const raw of rules) {
    const rule: WatchFolderRule = { ...raw };
    if (!rule.enabled) {
      applied.push(rule);
      continue;
    }
    const validation = isRuleValid(rule);
    if (!validation.valid) {
      errors.push(ctx.t('watcherInvalid', { reason: validation.reason || '' }));
      applied.push({ ...rule, enabled: false });
      continue;
    }
    const result = watchManager.start(rule, event => {
      void handleWatchFile(ctx, event.ruleId, event.filePath);
    });
    if (!result.started) {
      errors.push(ctx.t('watcherInvalid', { reason: result.reason || '' }));
      applied.push({ ...rule, enabled: false });
      continue;
    }
    activeIds.add(rule.id);
    applied.push(rule);
  }

  for (const ruleId of watchManager.getActiveRuleIds()) {
    if (!activeIds.has(ruleId)) watchManager.stop(ruleId);
  }
  return { applied, errors };
}

/** 定时归档轮询回调：仅提交新增/改文件到共享 JobQueue，并回写 lastRunAt */
function handleScheduleTick(ctx: IpcContext, results: ScheduleTickResult[]): void {
  const current = loadSettings(app.getPath('userData'));
  const rules = current.scheduledTasks || [];
  const patchById = new Map<string, string>();
  for (const result of results) {
    if (!result.due) continue;
    const rule = rules.find(item => item.id === result.ruleId);
    if (rule && result.lastRunAt) patchById.set(rule.id, result.lastRunAt);
    if (!rule || !isScheduleRuleValid(rule).valid || result.files.length === 0) continue;
    const userDataDir = app.getPath('userData');
    if (rule.actionType === 'workflow' && rule.workflowId) {
      void executeWorkflow({
        userDataDir,
        workflowIdOrName: rule.workflowId,
        inputPaths: result.files,
        outputDir: rule.outputDir,
        converter: ctx.converter
      }).then(wfRes => {
        const primary = wfRes.deliveryZipPath || wfRes.recipeOutput || wfRes.converted[0] || rule.outputDir;
        if (!wfRes.blocked && wfRes.errors.length === 0) {
          notify(ctx.t('watcherNotifySuccess', { name: rule.name }), primary);
        } else {
          notify(ctx.t('watcherNotifyError', { name: rule.name }), wfRes.blocked ? 'Pre-flight blocked' : (wfRes.errors[0] || ctx.t('errGeneric')));
        }
        ctx.getMainWindow()?.webContents.send('history-updated');
      }).catch(error => {
        logger.error(userDataDir, `scheduled workflow failed: ${error instanceof Error ? error.message : String(error)}`);
      });
      continue;
    }
    const preset = listPresets(userDataDir).find(item => item.id === rule.presetId);
    const targetFormat = preset?.targetFormat || current.lastTargetFormat;
    for (const filePath of result.files) {
      ctx.jobQueue.submit({
        source: 'scheduler',
        inputPath: filePath,
        options: {
          ...(preset?.options || {}),
          targetFormat,
          outputDir: rule.outputDir,
          conflictStrategy: current.conflictStrategy
        }
      });
    }
  }
  if (patchById.size > 0) {
    saveSettings(app.getPath('userData'), {
      scheduledTasks: rules.map(rule => patchById.has(rule.id)
        ? { ...rule, lastRunAt: patchById.get(rule.id) }
        : rule)
    });
  }
}

export function startScheduler(ctx: IpcContext, rules: ScheduledTaskRule[]): void {
  const enabled = rules.filter(rule => isScheduleRuleValid(rule).valid);
  scheduler.start(enabled, results => handleScheduleTick(ctx, results));
}

export function registerAutomationIpc(ctx: IpcContext): void {
  /* ========== v2.0 阶段 3：可选 AI 辅助排版（默认关闭，Diff 确认后才写回） ========== */

  ipcMain.handle('ai-set-api-key', async (_event, plainKey: string): Promise<{ saved: boolean; message: string }> => {
    if (typeof plainKey !== 'string') return { saved: false, message: '无效的密钥' };
    const key = plainKey.trim();
    if (!key) {
      saveSettings(app.getPath('userData'), { aiConfig: { ...loadSettings(app.getPath('userData')).aiConfig, apiKeyEncrypted: undefined } });
      return { saved: true, message: ctx.t('aiApiKeyClear') };
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return { saved: false, message: '当前系统不支持安全加密存储 API 密钥' };
    }
    const encrypted = safeStorage.encryptString(key).toString('base64');
    const current = loadSettings(app.getPath('userData')).aiConfig;
    saveSettings(app.getPath('userData'), { aiConfig: { ...current, apiKeyEncrypted: encrypted } });
    return { saved: true, message: ctx.t('aiApiKeySaved') };
  });

  ipcMain.handle('ai-get-status', async (): Promise<{ hasKey: boolean; encryptionAvailable: boolean }> => ({
    hasKey: !!loadSettings(app.getPath('userData')).aiConfig.apiKeyEncrypted,
    encryptionAvailable: safeStorage.isEncryptionAvailable()
  }));

  ipcMain.handle('ai-test-connection', async (): Promise<{ ok: boolean; message: string }> => {
    const config = loadSettings(app.getPath('userData')).aiConfig;
    return testAiConnection({ config, apiKey: decryptApiKey() });
  });

  /** 返回修改前后文本供 AiDiffModal 对比；绝不写文件 */
  ipcMain.handle('ai-run-task', async (_event, outputPath: string, task: AiTask): Promise<{
    before: string;
    after: string;
    outputPath: string;
  } | null> => {
    const config = loadSettings(app.getPath('userData')).aiConfig;
    if (!isAiEnabled(config) || !config.tasks.includes(task)) return null;
    const ext = path.extname(outputPath).toLowerCase();
    if (!AI_TEXT_EXTENSIONS.includes(ext)) return null;
    let before: string;
    try {
      const stat = fs.statSync(outputPath);
      if (!stat.isFile() || stat.size > AI_MAX_INPUT_BYTES) return null;
      before = fs.readFileSync(outputPath, 'utf-8');
    } catch {
      return null;
    }
    if (!before.trim()) return null;
    const after = await requestAiCompletion({ config, apiKey: decryptApiKey(), task, content: before });
    return { before, after, outputPath };
  });

  /** 仅在用户点击 AiDiffModal「应用修改」后调用，写回目标文件 */
  ipcMain.handle('ai-apply-result', async (_event, outputPath: string, content: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const ext = path.extname(outputPath).toLowerCase();
      if (!AI_TEXT_EXTENSIONS.includes(ext)) return { success: false, error: '不支持写入该类型的文件' };
      fs.writeFileSync(outputPath, content, 'utf-8');
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : '写入失败' };
    }
  });

  /* ========== v2.0 阶段 3：热文件夹自动转换 ========== */

  ipcMain.handle('watch-get-rules', async (): Promise<WatchFolderRule[]> => {
    return loadSettings(app.getPath('userData')).watchFolders;
  });

  ipcMain.handle('watch-apply-rules', async (_event, rules: WatchFolderRule[]): Promise<{
    rules: WatchFolderRule[];
    errors: string[];
  }> => {
    const synced = syncWatchers(ctx, Array.isArray(rules) ? rules : []);
    saveSettings(app.getPath('userData'), { watchFolders: synced.applied });
    return { rules: synced.applied, errors: synced.errors };
  });

  ipcMain.handle('watch-stop-all', async (): Promise<WatchFolderRule[]> => {
    watchManager.stopAll();
    const rules = loadSettings(app.getPath('userData')).watchFolders.map(rule => ({ ...rule, enabled: false }));
    saveSettings(app.getPath('userData'), { watchFolders: rules });
    return rules;
  });

}
