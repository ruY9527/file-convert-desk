import { JobQueue, WorkerHandle, WorkerMessage, WorkerFactory } from '../src/main/job-queue';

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

describe('阶段 2：统一任务队列与 Worker 隔离', () => {
  test('并发数受控（maxConcurrency=2），全部任务最终完成', async () => {
    const created: MockWorker[] = [];
    let running = 0;
    let peak = 0;
    const factory = makeFactory((worker, msg) => {
      if (msg.type !== 'convert') return;
      running += 1;
      peak = Math.max(peak, running);
      setTimeout(() => {
        running -= 1;
        worker.emit({ type: 'done', jobId: msg.jobId, result: { success: true, outputPath: `${msg.inputPath}.out` } });
      }, 30);
    }, created);

    const queue = new JobQueue(factory, async () => Buffer.from('%PDF-'), { maxConcurrency: 2 });
    try {
      const jobs = [1, 2, 3, 4].map(i => queue.submit({
        source: i === 1 ? 'manual' : i === 2 ? 'watch-folder' : 'mini-window',
        inputPath: `/in/file${i}.md`,
        options: { targetFormat: 'pdf' }
      }));
      const results = await Promise.all(jobs.map(j => j.done));
      expect(results.every(r => r.success)).toBe(true);
      expect(peak).toBe(2);
      expect(queue.listJobs()).toHaveLength(4);
    } finally {
      queue.shutdown();
    }
  });

  test('超时保护：无心跳且超时时终止 Worker 并标记失败', async () => {
    const created: MockWorker[] = [];
    const queue = new JobQueue(makeFactory(() => {}, created), async () => Buffer.alloc(0), {
      maxConcurrency: 1,
      defaultTimeoutMs: 150
    });
    try {
      const { done } = queue.submit({ source: 'manual', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      const result = await done;
      expect(result.success).toBe(false);
      expect(result.error).toContain('超时');
      expect(created[0].terminated).toBe(true);
    } finally {
      queue.shutdown();
    }
  });

  test('心跳续期：长任务期间持续上报不被超时误杀', async () => {
    const created: MockWorker[] = [];
    const factory = makeFactory((worker, msg) => {
      if (msg.type !== 'convert') return;
      const hb = setInterval(() => worker.emit({ type: 'heartbeat', jobId: msg.jobId }), 60);
      setTimeout(() => {
        clearInterval(hb);
        worker.emit({ type: 'done', jobId: msg.jobId, result: { success: true, outputPath: '/out/a.pdf' } });
      }, 1700);
    }, created);
    const queue = new JobQueue(factory, async () => Buffer.alloc(0), {
      maxConcurrency: 1,
      defaultTimeoutMs: 400
    });
    try {
      const { done } = queue.submit({ source: 'manual', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      const result = await done;
      expect(result.success).toBe(true);
      // 心跳避免超时误杀，但任务完成后 Worker 必须被释放
      expect(created[0].terminated).toBe(true);
    } finally {
      queue.shutdown();
    }
  });

  test('取消 pending 任务直接标记 cancelled；取消 running 任务发送中止信号', async () => {
    const created: MockWorker[] = [];
    const factory = makeFactory((worker, msg) => {
      if (msg.type === 'convert') {
        // 不主动完成，等待取消
      }
      if (msg.type === 'cancel') {
        worker.emit({ type: 'cancelled', jobId: msg.jobId });
      }
    }, created);
    const queue = new JobQueue(factory, async () => Buffer.alloc(0), { maxConcurrency: 1 });
    try {
      const first = queue.submit({ source: 'manual', inputPath: '/in/1.md', options: { targetFormat: 'pdf' } });
      const second = queue.submit({ source: 'manual', inputPath: '/in/2.md', options: { targetFormat: 'pdf' } });
      expect(queue.cancelJob(second.jobId)).toBe(true);
      expect((await second.done).error).toBe('已取消');
      expect(queue.getJob(second.jobId)?.status).toBe('cancelled');

      expect(queue.cancelJob(first.jobId)).toBe(true);
      expect((await first.done).error).toBe('已取消');
      expect(queue.getJob(first.jobId)?.status).toBe('cancelled');
    } finally {
      queue.shutdown();
    }
  });

  test('Worker 非预期崩溃后自动重新入队并成功', async () => {
    const created: MockWorker[] = [];
    let first = true;
    const factory = makeFactory((worker, msg) => {
      if (msg.type !== 'convert') return;
      if (first) {
        first = false;
        setTimeout(() => worker.crash(137), 10);
      } else {
        setTimeout(() => worker.emit({
          type: 'done', jobId: msg.jobId, result: { success: true, outputPath: '/out/recovered.pdf' }
        }), 10);
      }
    }, created);
    const queue = new JobQueue(factory, async () => Buffer.alloc(0), { maxConcurrency: 1 });
    try {
      const { done } = queue.submit({
        source: 'watch-folder', inputPath: '/in/a.md', options: { targetFormat: 'pdf' }, maxRetries: 1
      });
      const result = await done;
      expect(result.success).toBe(true);
      expect(result.outputPath).toBe('/out/recovered.pdf');
      expect(created.length).toBe(2);
    } finally {
      queue.shutdown();
    }
  });

  test('printToPDF 回调主进程渲染并把 PDF Buffer 回传 Worker', async () => {
    const created: MockWorker[] = [];
    const factory = makeFactory((worker, msg) => {
      if (msg.type === 'convert') {
        worker.emit({ type: 'render-pdf', jobId: msg.jobId, html: '<p>hi</p>', options: msg.options });
      }
      if (msg.type === 'render-pdf-result') {
        const pdf = Buffer.from(msg.pdfBase64 || '', 'base64');
        worker.emit({
          type: 'done',
          jobId: msg.jobId,
          result: { success: pdf.subarray(0, 5).toString() === '%PDF-', outputPath: '/out/real.pdf' }
        });
      }
    }, created);
    const queue = new JobQueue(factory, async () => Buffer.from('%PDF-1.4 fake'), { maxConcurrency: 1 });
    try {
      const { done } = queue.submit({ source: 'manual', inputPath: '/in/a.md', options: { targetFormat: 'pdf' } });
      expect((await done).success).toBe(true);
    } finally {
      queue.shutdown();
    }
  });

  test('可动态修改并发数', () => {
    const queue = new JobQueue(makeFactory(() => {}), async () => Buffer.alloc(0), { maxConcurrency: 2 });
    try {
      queue.setConcurrency(4);
      expect(queue.concurrency).toBe(4);
      queue.setConcurrency(1);
      expect(queue.concurrency).toBe(1);
      queue.setConcurrency(99);
      expect(queue.concurrency).toBe(4);
    } finally {
      queue.shutdown();
    }
  });
});
