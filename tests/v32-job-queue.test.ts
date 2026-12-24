import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  JobQueue, WorkerHandle, WorkerMessage, WorkerFactory,
  computeJobDedupKey, dedupKeyFromOptions
} from '../src/main/job-queue';
import { checkDuplicateItem, checkDuplicates } from '../src/main/duplicate-check';
import { HistoryEntry } from '../src/types';

class MockWorker implements WorkerHandle {
  messages: WorkerMessage[] = [];
  private messageHandlers: ((m: unknown) => void)[] = [];
  private exitHandlers: ((code: number) => void)[] = [];
  terminated = false;
  constructor(private readonly onConvert: (worker: MockWorker, msg: WorkerMessage) => void) {}
  postMessage(message: unknown): void {
    const msg = message as WorkerMessage;
    this.messages.push(msg);
    this.onConvert(this, msg);
  }
  onMessage(handler: (message: unknown) => void): void { this.messageHandlers.push(handler); }
  onExit(handler: (code: number) => void): void { this.exitHandlers.push(handler); }
  terminate(): void { this.terminated = true; }
  emit(message: WorkerMessage): void { this.messageHandlers.forEach(h => h(message)); }
  crash(code = 1): void { this.exitHandlers.forEach(h => h(code)); }
}

function makeFactory(
  onConvert: (worker: MockWorker, msg: WorkerMessage) => void,
  created: MockWorker[] = []
): WorkerFactory {
  return () => {
    const w = new MockWorker(onConvert);
    created.push(w);
    return w;
  };
}

const complete = (worker: MockWorker, jobId: string, inputPath: string) => {
  worker.emit({ type: 'done', jobId, result: { success: true, outputPath: `${inputPath}.out` } });
};

describe('v3.2 阶段 1：去重键规范化与 JobQueue 控制增强', () => {
  test('computeJobDedupKey 区分目标格式与全部关键选项', () => {
    const base = { inputPath: '/in/a.md', targetFormat: 'pdf' as const };
    const k0 = computeJobDedupKey(base, 'win32');
    expect(computeJobDedupKey({ ...base, targetFormat: 'docx' }, 'win32')).not.toBe(k0);
    expect(computeJobDedupKey({ ...base, outputDir: '/out1' }, 'win32')).not.toBe(k0);
    expect(computeJobDedupKey({ ...base, pageRanges: '1-3' }, 'win32')).not.toBe(k0);
    expect(computeJobDedupKey({ ...base, ocrEnabled: true }, 'win32')).not.toBe(k0);
    expect(computeJobDedupKey({ ...base, ocrEnabled: true, ocrLang: 'chi_sim' }, 'win32'))
      .not.toBe(computeJobDedupKey({ ...base, ocrEnabled: true, ocrLang: 'eng' }, 'win32'));
    expect(computeJobDedupKey({ ...base, pdfTheme: 'academic' }, 'win32')).not.toBe(k0);
    expect(computeJobDedupKey({ ...base, pageOrientation: 'landscape' }, 'win32')).not.toBe(k0);
    expect(computeJobDedupKey({ ...base, redactEnabled: true }, 'win32')).not.toBe(k0);
    // 空白页码范围不影响规范化
    expect(computeJobDedupKey({ ...base, pageRanges: '  ' }, 'win32')).toBe(k0);
  });

  test('Windows 路径大小写不敏感且分隔符统一，POSIX 保留大小写', () => {
    expect(computeJobDedupKey({ inputPath: 'C:\\In\\A.MD', targetFormat: 'pdf' }, 'win32'))
      .toBe(computeJobDedupKey({ inputPath: 'c:/in/a.md', targetFormat: 'pdf' }, 'win32'));
    expect(computeJobDedupKey({ inputPath: '/in/a.md', targetFormat: 'pdf' }, 'linux'))
      .not.toBe(computeJobDedupKey({ inputPath: '/in/A.md', targetFormat: 'pdf' }, 'linux'));
    expect(dedupKeyFromOptions('/in/a.md', {
      targetFormat: 'pdf', outputDir: 'C:\\Out\\', pageRanges: '1-2', ocrEnabled: true, ocrLang: 'chi_sim'
    }, 'win32')).toContain('|pdf|');
  });

  test('后台自动化来源活跃去重拦截，allowDuplicate 放行且改参数不误伤', async () => {
    const created: MockWorker[] = [];
    const queue = new JobQueue(makeFactory(() => {}, created), async () => Buffer.alloc(0), { maxConcurrency: 1 });
    try {
      const first = queue.submit({ source: 'watch-folder', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      expect(first.duplicate).toBe(false);
      expect(queue.findActiveDuplicate(first.job.dedupKey)?.id).toBe(first.jobId);

      const dup = queue.submit({ source: 'scheduler', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      expect(dup.duplicate).toBe(true);
      expect(dup.existingJob?.id).toBe(first.jobId);
      expect((await dup.done).skippedAsDuplicate).toBe(true);
      expect(queue.listJobs()).toHaveLength(1);

      const changed = queue.submit({ source: 'project', inputPath: '/in/a.md', options: { targetFormat: 'docx' } });
      expect(changed.duplicate).toBe(false);
      expect(queue.listJobs()).toHaveLength(2);

      const forced = queue.submit(
        { source: 'watch-folder', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } },
        { allowDuplicate: true }
      );
      expect(forced.duplicate).toBe(false);
      expect(queue.listJobs()).toHaveLength(3);

      // 手动来源默认允许重复（由前端汇总弹窗决定是否提交）
      const manual = queue.submit({ source: 'manual', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      expect(manual.duplicate).toBe(false);
    } finally {
      queue.shutdown();
    }
  });

  test('movePendingToFront 仅对 pending 生效，置顶后下次 pump 优先执行', async () => {
    const created: MockWorker[] = [];
    const queue = new JobQueue(makeFactory(() => {}, created), async () => Buffer.alloc(0), { maxConcurrency: 1 });
    try {
      const a = queue.submit({ source: 'manual', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      const b = queue.submit({ source: 'manual', inputPath: '/in/b.md', options: { targetFormat: 'pdf' } });
      const c = queue.submit({ source: 'manual', inputPath: '/in/c.md', options: { targetFormat: 'pdf' } });
      const d = queue.submit({ source: 'manual', inputPath: '/in/d.md', options: { targetFormat: 'pdf' } });
      expect(queue.getJob(a.jobId)?.status).toBe('running');
      expect(queue.movePendingToFront(d.jobId)).toBe(true);
      expect(queue.movePendingToFront(a.jobId)).toBe(false); // running 不可置顶
      complete(created[0], a.jobId, '/in/a.md');
      expect(queue.getJob(d.jobId)?.status).toBe('running');
      expect(queue.getJob(b.jobId)?.status).toBe('pending');
      complete(created[1], d.jobId, '/in/d.md');
      expect(queue.getJob(b.jobId)?.status).toBe('running');
      complete(created[2], b.jobId, '/in/b.md');
      expect(queue.getJob(c.jobId)?.status).toBe('running');
      complete(created[3], c.jobId, '/in/c.md');
      expect((await Promise.all([a.done, b.done, c.done, d.done])).every(r => r.success)).toBe(true);
    } finally {
      queue.shutdown();
    }
  });

  test('pause 停止派发新任务但不强杀运行中 Worker，resume 立即恢复', async () => {
    const created: MockWorker[] = [];
    const queue = new JobQueue(makeFactory(() => {}, created), async () => Buffer.alloc(0), { maxConcurrency: 1 });
    try {
      const a = queue.submit({ source: 'manual', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      expect(created).toHaveLength(1);
      queue.pause();
      expect(queue.paused).toBe(true);
      const b = queue.submit({ source: 'manual', inputPath: '/in/b.md', options: { targetFormat: 'pdf' } });
      expect(created).toHaveLength(1);
      expect(queue.getJob(b.jobId)?.status).toBe('pending');
      expect(created[0].terminated).toBe(false); // 未强杀运行中 Worker
      queue.resume();
      expect(queue.paused).toBe(false);
      complete(created[0], a.jobId, '/in/a.md');
      expect(queue.getJob(b.jobId)?.status).toBe('running');
      expect(created).toHaveLength(2);
      complete(created[1], b.jobId, '/in/b.md');
      expect((await Promise.all([a.done, b.done])).every(r => r.success)).toBe(true);
    } finally {
      queue.shutdown();
    }
  });

  test('cancelAllPending 批量取消等待任务且不影响运行中任务；clearFinished 清理终态', async () => {
    const created: MockWorker[] = [];
    const queue = new JobQueue(makeFactory(() => {}, created), async () => Buffer.alloc(0), { maxConcurrency: 1 });
    try {
      const a = queue.submit({ source: 'manual', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      const b = queue.submit({ source: 'manual', inputPath: '/in/b.md', options: { targetFormat: 'pdf' } });
      const c = queue.submit({ source: 'manual', inputPath: '/in/c.md', options: { targetFormat: 'pdf' } });
      expect(queue.cancelAllPending()).toBe(2);
      expect(queue.getJob(b.jobId)?.status).toBe('cancelled');
      expect(queue.getJob(c.jobId)?.status).toBe('cancelled');
      expect(queue.getJob(a.jobId)?.status).toBe('running');
      expect(queue.getSnapshot().counts).toMatchObject({ running: 1, cancelled: 2 });
      complete(created[0], a.jobId, '/in/a.md');
      await a.done;
      expect(queue.clearFinished()).toBe(3);
      expect(queue.listJobs()).toHaveLength(0);
    } finally {
      queue.shutdown();
    }
  });

  test('已完成任务超过 200 条自动淘汰最早记录', async () => {
    const created: MockWorker[] = [];
    const queue = new JobQueue(makeFactory((w, msg) => {
      if (msg.type === 'convert') complete(w, msg.jobId, msg.inputPath!);
    }, created), async () => Buffer.alloc(0), { maxConcurrency: 1 });
    try {
      const ids: string[] = [];
      for (let i = 0; i < 206; i += 1) {
        ids.push(queue.submit({ source: 'manual', inputPath: `/in/f${i}.md`, options: { targetFormat: 'pdf' } }).jobId);
      }
      const remaining = queue.listJobs();
      expect(remaining).toHaveLength(200);
      expect(remaining.map(j => j.id)).toEqual(ids.slice(6));
      expect(queue.getSnapshot().counts.completed).toBe(200);
    } finally {
      queue.shutdown();
    }
  });

  test('状态跃迁即时推送，纯百分比进度按 150ms 节流广播', async () => {
    const created: MockWorker[] = [];
    const snapshots: number[] = [];
    const queue = new JobQueue(
      makeFactory((w, msg) => {
        if (msg.type === 'convert') {
          w.emit({ type: 'progress', jobId: msg.jobId, progress: { status: 'converting', progress: 11 } });
          w.emit({ type: 'progress', jobId: msg.jobId, progress: { status: 'converting', progress: 42 } });
          w.emit({ type: 'progress', jobId: msg.jobId, progress: { status: 'converting', progress: 88 } });
          setTimeout(() => complete(w, msg.jobId, msg.inputPath!), 220);
        }
      }, created),
      async () => Buffer.alloc(0),
      { maxConcurrency: 1, onSnapshot: snap => snapshots.push(snap.jobs[0]?.progress ?? -1) }
    );
    try {
      const { done } = queue.submit({ source: 'manual', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      await done;
      // 入队(0) + 启动(0) 立即推送，3 次高频进度合并为 1 次节流推送(88)，完成(100) 立即推送
      expect(snapshots).toContain(0);
      expect(snapshots).toContain(100);
      expect(snapshots.filter(v => v === 88)).toHaveLength(1);
      expect(snapshots.length).toBeLessThanOrEqual(5);
    } finally {
      queue.shutdown();
    }
  });
});

describe('v3.2 阶段 4：近期已完成软提醒校验（mtimeMs / size / 输出存在性）', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-dup-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  const entry = (overrides: Partial<HistoryEntry> = {}): HistoryEntry => ({
    id: 'h1',
    sourcePath: path.join(tmp, 'a.md'),
    sourceName: 'a.md',
    sourceFormat: 'md',
    targetFormat: 'pdf',
    outputPath: path.join(tmp, 'a.pdf'),
    status: 'success',
    createdAt: new Date().toISOString(),
    sourceMtimeMs: 1000,
    sourceSize: 42,
    ...overrides
  });

  test('active 检测优先于 recent-completed', () => {
    const input = path.join(tmp, 'a.md');
    const activeJob = {
      id: 'j1', source: 'manual' as const, inputPath: input,
      options: { targetFormat: 'pdf' as const }, status: 'running' as const,
      progress: 35, attempts: 1, maxRetries: 1, timeoutMs: 1000, createdAt: 0, dedupKey: 'k'
    };
    const result = checkDuplicateItem({ inputPath: input, targetFormat: 'pdf' }, {
      findActiveDuplicate: () => activeJob,
      history: [entry()],
      stat: () => ({ mtimeMs: 1000, size: 42 }),
      exists: () => true
    });
    expect(result.status).toBe('active');
    expect(result.activeJob?.progress).toBe(35);
  });

  test('mtimeMs + size 未变且输出文件仍存在 → recent-completed', () => {
    const input = path.join(tmp, 'a.md');
    const result = checkDuplicateItem({ inputPath: input, targetFormat: 'pdf' }, {
      findActiveDuplicate: () => undefined,
      history: [entry()],
      stat: () => ({ mtimeMs: 1000, size: 42 }),
      exists: () => true
    });
    expect(result.status).toBe('recent-completed');
    expect(result.recentEntry?.id).toBe('h1');
  });

  test('修改 mtimeMs / size、输出丢失、更换目标格式、旧记录缺指纹均不触发软拦截', () => {
    const input = path.join(tmp, 'a.md');
    const deps = {
      findActiveDuplicate: () => undefined,
      history: [entry()],
      stat: () => ({ mtimeMs: 1000, size: 42 }),
      exists: () => true
    };
    expect(checkDuplicateItem({ inputPath: input, targetFormat: 'pdf' }, {
      ...deps, stat: () => ({ mtimeMs: 2000, size: 42 })
    }).status).toBe('none');
    expect(checkDuplicateItem({ inputPath: input, targetFormat: 'pdf' }, {
      ...deps, stat: () => ({ mtimeMs: 1000, size: 99 })
    }).status).toBe('none');
    expect(checkDuplicateItem({ inputPath: input, targetFormat: 'pdf' }, {
      ...deps, exists: () => false
    }).status).toBe('none');
    expect(checkDuplicateItem({ inputPath: input, targetFormat: 'docx' }, deps).status).toBe('none');
    expect(checkDuplicateItem({ inputPath: input, targetFormat: 'pdf' }, {
      ...deps, history: [entry({ sourceMtimeMs: undefined, sourceSize: undefined })]
    }).status).toBe('none');
  });

  test('批量检测逐项返回独立结果', () => {
    const a = path.join(tmp, 'a.md');
    const b = path.join(tmp, 'b.md');
    const results = checkDuplicates(
      [{ inputPath: a, targetFormat: 'pdf' }, { inputPath: b, targetFormat: 'pdf' }],
      {
        findActiveDuplicate: key => key.includes('b.md')
          ? { id: 'jb', source: 'manual', inputPath: b, options: { targetFormat: 'pdf' }, status: 'pending', progress: 0, attempts: 0, maxRetries: 1, timeoutMs: 1000, createdAt: 0, dedupKey: key }
          : undefined,
        history: [entry()],
        stat: () => ({ mtimeMs: 1000, size: 42 }),
        exists: () => true
      }
    );
    expect(results.map(r => r.status)).toEqual(['recent-completed', 'active']);
  });
});
