/**
 * 轻量定时归档任务（v2.8 阶段 4）。
 * 应用运行期间通过 60s 轮询检查触发（防休眠漂移与长 setTimeout 漂移），
 * 仅提交自 lastRunAt 之后新增/修改的文件到共享 JobQueue；防重入；
 * before-quit 干净停止定时器，不注册开机自启或后台常驻进程。
 */
import * as fs from 'fs';
import { ScheduledTaskRule, ScheduleSpec } from '../types';
import { scanFolder } from './folder-scanner';
import { isRuleValid, isTempOrHidden } from './watch-folder';

export type { ScheduledTaskRule, ScheduleSpec };
export const SCHEDULER_POLL_MS = 60_000;

export interface ScheduleTickResult {
  ruleId: string;
  due: boolean;
  files: string[];
  lastRunAt?: string;
}

/** 纯函数：判断规则此刻是否应触发（依据 lastRunAt 与当前时间比较） */
export function isRuleDue(rule: ScheduledTaskRule, now: number = Date.now()): boolean {
  if (!rule.enabled) return false;
  const schedule = rule.schedule;
  if (schedule.kind === 'interval') {
    const hours = Math.max(0.1, Math.min(720, Number(schedule.hours) || 1));
    const intervalMs = hours * 3600 * 1000;
    if (!rule.lastRunAt) return true;
    const last = Date.parse(rule.lastRunAt);
    return !Number.isFinite(last) || now - last >= intervalMs;
  }

  // daily：到达指定时分，且上一次触发不在同一天的同一分钟之后
  const current = new Date(now);
  const target = new Date(current);
  target.setHours(
    Math.max(0, Math.min(23, Math.floor(schedule.hour))),
    Math.max(0, Math.min(59, Math.floor(schedule.minute))),
    0, 0
  );
  if (current.getTime() < target.getTime()) return false;
  if (!rule.lastRunAt) return true;
  const last = new Date(rule.lastRunAt);
  if (Number.isNaN(last.getTime())) return true;
  return !(
    last.getFullYear() === current.getFullYear() &&
    last.getMonth() === current.getMonth() &&
    last.getDate() === current.getDate() &&
    last.getHours() === target.getHours() &&
    last.getMinutes() === target.getMinutes()
  );
}

/** 纯函数：校验定时规则（复用热文件夹的目录防循环校验） */
export function isScheduleRuleValid(rule: ScheduledTaskRule): { valid: boolean; reason?: string } {
  const base = isRuleValid(rule);
  if (!base.valid) return base;
  if (!rule.name || !rule.name.trim()) return { valid: false, reason: '规则名称不能为空' };
  if (rule.schedule.kind === 'daily') {
    if (!Number.isInteger(rule.schedule.hour) || rule.schedule.hour < 0 || rule.schedule.hour > 23 ||
        !Number.isInteger(rule.schedule.minute) || rule.schedule.minute < 0 || rule.schedule.minute > 59) {
      return { valid: false, reason: '每日时间无效' };
    }
  } else if (!Number.isFinite(rule.schedule.hours) || rule.schedule.hours <= 0 || rule.schedule.hours > 720) {
    return { valid: false, reason: '间隔小时数须在 0~720 之间' };
  }
  return { valid: true };
}

/** 收集自 sinceMs 之后新增或修改过的受支持文件 */
export function collectChangedFiles(inputDir: string, sinceMs: number): string[] {
  const { files } = scanFolder(inputDir);
  const changed: string[] = [];
  for (const filePath of files) {
    try {
      if (isTempOrHidden(filePath.split(/[\\/]/).pop() || '')) continue;
      const stat = fs.statSync(filePath);
      if (stat.isFile() && stat.mtimeMs >= sinceMs) changed.push(filePath);
    } catch {
      // 文件可能在扫描瞬间被删除，忽略
    }
  }
  return changed;
}

/** 纯函数：对一组规则计算一次轮询应触发的文件（不执行转换） */
export function evaluateScheduleTick(
  rules: ScheduledTaskRule[],
  now: number = Date.now()
): ScheduleTickResult[] {
  return rules.map(rule => {
    if (!isRuleDue(rule, now)) return { ruleId: rule.id, due: false, files: [] };
    const sinceMs = rule.lastRunAt ? Date.parse(rule.lastRunAt) : 0;
    const files = collectChangedFiles(rule.inputDir, Number.isFinite(sinceMs) ? sinceMs : 0);
    return { ruleId: rule.id, due: true, files, lastRunAt: new Date(now).toISOString() };
  });
}

/** 管理单一 60s 轮询定时器；防重入；退出前统一释放 */
export class SchedulerManager {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private rules: ScheduledTaskRule[] = [];
  private onTick: (results: ScheduleTickResult[]) => void = () => {};

  start(
    rules: ScheduledTaskRule[],
    onTick: (results: ScheduleTickResult[]) => void,
    pollMs: number = SCHEDULER_POLL_MS
  ): void {
    this.stop();
    this.rules = rules;
    this.onTick = onTick;
    this.timer = setInterval(() => void this.tick(), pollMs);
    // 避免在测试环境挂起进程
    this.timer.unref?.();
  }

  updateRules(rules: ScheduledTaskRule[]): void {
    this.rules = rules;
  }

  async tick(now: number = Date.now()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const results = evaluateScheduleTick(this.rules, now);
      if (results.some(result => result.due)) this.onTick(results);
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  get active(): boolean {
    return this.timer !== null;
  }
}
