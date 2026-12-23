import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  isRuleDue, isScheduleRuleValid, collectChangedFiles,
  evaluateScheduleTick, SchedulerManager, SCHEDULER_POLL_MS
} from '../src/main/scheduler';
import { ScheduledTaskRule } from '../src/types';

const baseRule = (extra: Partial<ScheduledTaskRule> = {}): ScheduledTaskRule => ({
  id: 'r1',
  name: '归档任务',
  enabled: true,
  inputDir: '/tmp/in',
  outputDir: '/tmp/out',
  presetId: 'p1',
  schedule: { kind: 'daily', hour: 9, minute: 0 },
  ...extra
});

describe('定时归档规则触发逻辑', () => {
  test('daily 到达指定时刻才触发，同一分钟不重复触发', () => {
    const now = new Date('2026-12-23T09:00:30+08:00').getTime();
    const rule = baseRule();
    expect(isRuleDue(rule, now)).toBe(true);
    expect(isRuleDue({ ...rule, lastRunAt: new Date(now).toISOString() }, now)).toBe(false);
    expect(isRuleDue(rule, new Date('2026-12-23T08:59:59+08:00').getTime())).toBe(false);
    // 次日同一时刻再次触发
    const nextDay = new Date('2026-12-24T09:00:10+08:00').getTime();
    expect(isRuleDue({ ...rule, lastRunAt: new Date(now).toISOString() }, nextDay)).toBe(true);
  });

  test('interval 按间隔小时数触发，未到期不触发', () => {
    const now = Date.parse('2026-12-23T12:00:00Z');
    const rule = baseRule({ schedule: { kind: 'interval', hours: 6 } });
    expect(isRuleDue(rule, now)).toBe(true);
    expect(isRuleDue({ ...rule, lastRunAt: new Date(now - 3 * 3600_000).toISOString() }, now)).toBe(false);
    expect(isRuleDue({ ...rule, lastRunAt: new Date(now - 7 * 3600_000).toISOString() }, now)).toBe(true);
  });

  test('停用规则永不触发；目录相同或无效时校验失败', () => {
    expect(isRuleDue(baseRule({ enabled: false }))).toBe(false);
    expect(isScheduleRuleValid(baseRule()).valid).toBe(true);
    expect(isScheduleRuleValid(baseRule({ inputDir: '/tmp/same', outputDir: '/tmp/same' })).valid).toBe(false);
    expect(isScheduleRuleValid(baseRule({ name: '' })).valid).toBe(false);
    expect(isScheduleRuleValid(baseRule({ schedule: { kind: 'daily', hour: 25, minute: 0 } })).valid).toBe(false);
    expect(SCHEDULER_POLL_MS).toBe(60_000);
  });
});

describe('新/改文件收集与轮询调度', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v28-sch-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  test('仅收集 lastRunAt 之后新增或修改的受支持文件', () => {
    const input = path.join(dir, 'in');
    const output = path.join(dir, 'out');
    fs.mkdirSync(input);
    fs.mkdirSync(output);
    const oldFile = path.join(input, 'old.md');
    const newFile = path.join(input, 'new.md');
    const hidden = path.join(input, '.hidden.md');
    fs.writeFileSync(oldFile, 'old');
    fs.writeFileSync(hidden, 'hidden');
    const past = Date.now() - 10_000;
    fs.utimesSync(oldFile, new Date(past), new Date(past));
    fs.writeFileSync(newFile, 'new');

    const changed = collectChangedFiles(input, past + 5_000);
    expect(changed).toEqual([newFile]);
  });

  test('evaluateScheduleTick 跳过未到期规则并产出 lastRunAt', () => {
    const input = path.join(dir, 'in');
    const output = path.join(dir, 'out');
    fs.mkdirSync(input);
    fs.mkdirSync(output);
    fs.writeFileSync(path.join(input, 'a.md'), 'a');
    const now = Date.parse('2026-12-23T09:00:00+08:00');
    const due = baseRule({ inputDir: input, outputDir: output, schedule: { kind: 'daily', hour: 9, minute: 0 } });
    const idle = baseRule({ id: 'r2', inputDir: input, outputDir: output, schedule: { kind: 'daily', hour: 18, minute: 0 } });
    const results = evaluateScheduleTick([due, idle], now);
    expect(results[0].due).toBe(true);
    expect(results[0].files).toHaveLength(1);
    expect(results[0].lastRunAt).toBe(new Date(now).toISOString());
    expect(results[1].due).toBe(false);
  });

  test('SchedulerManager 防重入、可停止', async () => {
    const manager = new SchedulerManager();
    let ticks = 0;
    manager.start([], () => { ticks += 1; }, 60_000);
    expect(manager.active).toBe(true);
    await Promise.all([manager.tick(), manager.tick()]);
    expect(ticks).toBe(0);
    manager.stop();
    expect(manager.active).toBe(false);
  });
});
