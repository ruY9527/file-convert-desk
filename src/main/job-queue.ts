import { ConversionOptions, ConversionResult, ConversionProgress } from '../types';

export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
export type JobSource = 'manual' | 'watch-folder' | 'mini-window' | 'scheduler' | 'project';

export interface ConversionJob {
  id: string;
  source: JobSource;
  inputPath: string;
  options: ConversionOptions;
  status: JobStatus;
  progress: number;
  message?: string;
  attempts: number;
  maxRetries: number;
  timeoutMs: number;
  outputPath?: string;
  error?: string;
  code?: ConversionResult['code'];
  candidatePath?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface WorkerHandle {
  postMessage(message: unknown): void;
  onMessage(handler: (message: unknown) => void): void;
  onExit(handler: (code: number) => void): void;
  terminate(): void;
}

export type WorkerFactory = () => WorkerHandle;
export type PdfRenderer = (html: string, options?: ConversionOptions) => Promise<Buffer>;

export interface WorkerMessage {
  type:
    | 'convert' | 'cancel'
    | 'progress' | 'heartbeat' | 'render-pdf'
    | 'render-pdf-result' | 'render-pdf-error'
    | 'done' | 'cancelled';
  jobId: string;
  inputPath?: string;
  progress?: ConversionProgress;
  html?: string;
  options?: ConversionOptions;
  pdfBase64?: string;
  result?: ConversionResult;
  error?: string;
}

export interface SubmitJobSpec {
  source: JobSource;
  inputPath: string;
  options: ConversionOptions;
  maxRetries?: number;
  timeoutMs?: number;
}

interface ActiveRun {
  worker: WorkerHandle;
  lastActivity: number;
  cancelTimer?: NodeJS.Timeout;
  /** 主动终止或取消时置位，用于区分非预期崩溃 */
  expectedStop: boolean;
}

const DEFAULT_TIMEOUT_MS = 120_000;
const TICK_MS = 1000;
const CANCEL_GRACE_MS = 2000;

/**
 * 统一转换任务队列：并发控制（1/2/4）、超时保护 + 心跳续期、取消、崩溃重启。
 * 手动批量、热文件夹、迷你悬浮窗全部通过 submit() 提交，避免多路并发抢占内存。
 */
export class JobQueue {
  private readonly jobs = new Map<string, ConversionJob>();
  private readonly pending: ConversionJob[] = [];
  private readonly active = new Map<string, ActiveRun>();
  private readonly ticker: NodeJS.Timeout;
  private readonly defaultTimeoutMs: number;
  private maxConcurrency: number;
  private seq = 0;

  constructor(
    private readonly workerFactory: WorkerFactory,
    private readonly renderPdf: PdfRenderer,
    options: {
      maxConcurrency?: number;
      defaultTimeoutMs?: number;
      onJobUpdate?: (job: ConversionJob) => void;
      onSuccess?: (job: ConversionJob, result: ConversionResult) => void;
    } = {}
  ) {
    this.maxConcurrency = options.maxConcurrency ?? 2;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.onJobUpdate = options.onJobUpdate;
    this.onSuccess = options.onSuccess;
    this.ticker = setInterval(() => this.checkTimeouts(), TICK_MS);
    this.ticker.unref?.();
  }

  private onJobUpdate?: (job: ConversionJob) => void;
  private onSuccess?: (job: ConversionJob, result: ConversionResult) => void;

  get concurrency(): number {
    return this.maxConcurrency;
  }

  setConcurrency(value: number): void {
    this.maxConcurrency = Math.max(1, Math.min(4, Math.floor(value)));
    this.pump();
  }

  getJob(jobId: string): ConversionJob | undefined {
    return this.jobs.get(jobId);
  }

  listJobs(): ConversionJob[] {
    return Array.from(this.jobs.values());
  }

  /** 提交任务并返回该任务的最终 ConversionResult */
  submit(spec: SubmitJobSpec): { jobId: string; done: Promise<ConversionResult> } {
    const jobId = `job-${Date.now()}-${++this.seq}`;
    const job: ConversionJob = {
      id: jobId,
      source: spec.source,
      inputPath: spec.inputPath,
      options: spec.options,
      status: 'pending',
      progress: 0,
      attempts: 0,
      maxRetries: spec.maxRetries ?? 1,
      timeoutMs: spec.timeoutMs ?? this.defaultTimeoutMs,
      createdAt: Date.now()
    };
    this.jobs.set(jobId, job);
    let resolveDone!: (result: ConversionResult) => void;
    const done = new Promise<ConversionResult>(resolve => { resolveDone = resolve; });
    this.pending.push(job);
    // 将 resolver 暂存于 job 的闭包映射
    this.resolvers.set(jobId, resolveDone);
    this.emit(job);
    this.pump();
    return { jobId, done };
  }

  private resolvers = new Map<string, (result: ConversionResult) => void>();

  /** 取消任务：pending 直接取消；running 发送中止信号，2 秒未退出则强制终止 Worker */
  cancelJob(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    if (job.status === 'pending') {
      const idx = this.pending.findIndex(item => item.id === jobId);
      if (idx >= 0) this.pending.splice(idx, 1);
      this.finish(job, { success: false, error: '已取消' }, 'cancelled');
      return true;
    }
    if (job.status !== 'running') return false;
    const run = this.active.get(jobId);
    if (!run) return false;
    // 防止快速连续点击取消重复发信号与叠加定时器
    if (run.cancelTimer) return true;
    run.worker.postMessage({ type: 'cancel', jobId });
    run.cancelTimer = setTimeout(() => {
      if (this.active.get(jobId) === run) {
        run.expectedStop = true;
        run.worker.terminate();
        this.finish(job, { success: false, error: '已取消' }, 'cancelled');
      }
    }, CANCEL_GRACE_MS);
    return true;
  }

  /** 释放全部定时器与 worker（应用退出前调用），并结算所有未完成任务避免悬挂 Promise */
  shutdown(): void {
    clearInterval(this.ticker);
    for (const run of this.active.values()) {
      run.expectedStop = true;
      if (run.cancelTimer) clearTimeout(run.cancelTimer);
      run.worker.terminate();
    }
    this.active.clear();
    for (const job of this.pending.splice(0)) {
      this.finish(job, { success: false, error: '已取消' }, 'cancelled');
    }
    for (const job of this.jobs.values()) {
      if (job.status === 'pending' || job.status === 'running') {
        this.finish(job, { success: false, error: '已取消' }, 'cancelled');
      }
    }
    this.resolvers.clear();
  }

  private emit(job: ConversionJob): void {
    this.onJobUpdate?.({ ...job });
  }

  private pump(): void {
    while (this.active.size < this.maxConcurrency && this.pending.length > 0) {
      const job = this.pending.shift();
      if (!job || job.status !== 'pending') continue;
      this.launch(job);
    }
  }

  private launch(job: ConversionJob): void {
    job.status = 'running';
    job.attempts += 1;
    job.startedAt = Date.now();
    job.progress = 0;
    this.emit(job);

    let worker: WorkerHandle;
    try {
      worker = this.workerFactory();
    } catch (error) {
      this.finish(job, { success: false, error: error instanceof Error ? error.message : '无法启动转换进程' }, 'failed');
      this.pump();
      return;
    }

    const run: ActiveRun = {
      worker,
      lastActivity: Date.now(),
      expectedStop: false
    };
    this.active.set(job.id, run);

    worker.onMessage(message => this.handleWorkerMessage(job, run, message as WorkerMessage));
    worker.onExit(code => this.handleWorkerExit(job, run, code));
    worker.postMessage({ type: 'convert', jobId: job.id, inputPath: job.inputPath, options: job.options });
  }

  private handleWorkerMessage(job: ConversionJob, run: ActiveRun, msg: WorkerMessage): void {
    if (!msg || msg.jobId !== job.id) return;
    run.lastActivity = Date.now();
    switch (msg.type) {
      case 'progress':
        if (msg.progress) {
          job.progress = msg.progress.progress;
          job.message = msg.progress.message;
          this.emit(job);
        }
        break;
      case 'heartbeat':
        break;
      case 'render-pdf':
        void this.renderPdfForWorker(job.id, msg.html || '', msg.options);
        break;
      case 'done':
        if (run.cancelTimer) clearTimeout(run.cancelTimer);
        this.active.delete(job.id);
        // 任务结束即释放 Worker，避免成功/失败路径残留 utilityProcess 子进程
        run.worker.terminate();
        this.finish(job, msg.result || { success: false, error: '转换未返回结果' }, msg.result?.success ? 'completed' : 'failed');
        this.pump();
        break;
      case 'cancelled':
        if (run.cancelTimer) clearTimeout(run.cancelTimer);
        this.active.delete(job.id);
        run.worker.terminate();
        this.finish(job, { success: false, error: '已取消' }, 'cancelled');
        this.pump();
        break;
    }
  }

  private handleWorkerExit(job: ConversionJob, run: ActiveRun, code: number): void {
    if (this.active.get(job.id) !== run) return;
    if (run.cancelTimer) clearTimeout(run.cancelTimer);
    this.active.delete(job.id);
    if (run.expectedStop) {
      this.finish(job, { success: false, error: '已取消' }, 'cancelled');
    } else if (job.attempts <= job.maxRetries) {
      // 非预期崩溃：重新入队，绝不拖垮主窗口
      job.status = 'pending';
      job.message = `转换进程异常退出（${code}），正在重试`;
      this.pending.push(job);
      this.emit(job);
      this.pump();
    } else {
      this.finish(job, { success: false, error: `转换进程异常退出（${code}）` }, 'failed');
      this.pump();
    }
  }

  private checkTimeouts(): void {
    const now = Date.now();
    for (const [jobId, run] of Array.from(this.active.entries())) {
      const job = this.jobs.get(jobId);
      if (!job) continue;
      if (now - run.lastActivity > job.timeoutMs) {
        run.expectedStop = true;
        this.active.delete(jobId);
        run.worker.terminate();
        this.finish(job, { success: false, error: `转换超时（超过 ${Math.round(job.timeoutMs / 1000)} 秒）` }, 'failed');
        this.pump();
      }
    }
  }

  /** 主进程调用 Chromium printToPDF 渲染后把 Buffer 回传给 Worker */
  private async renderPdfForWorker(jobId: string, html: string, options?: ConversionOptions): Promise<void> {
    const run = this.active.get(jobId);
    if (!run) return;
    try {
      const pdf = await this.renderPdf(html, options);
      run.worker.postMessage({ type: 'render-pdf-result', jobId, pdfBase64: pdf.toString('base64') });
    } catch (error) {
      run.worker.postMessage({
        type: 'render-pdf-error',
        jobId,
        error: error instanceof Error ? error.message : 'PDF 渲染失败'
      });
    }
  }

  private finish(job: ConversionJob, result: ConversionResult, status: JobStatus): void {
    if (job.status === 'completed' || job.status === 'cancelled' || job.status === 'failed') return;
    job.status = status;
    job.progress = status === 'completed' ? 100 : job.progress;
    job.outputPath = result.outputPath;
    job.error = result.error;
    job.code = result.code;
    job.candidatePath = result.candidatePath;
    job.finishedAt = Date.now();
    this.emit(job);
    if (status === 'completed' && result.success) {
      try { this.onSuccess?.(job, result); } catch { /* 后处理钩子绝不影响转换结果 */ }
    }
    this.resolvers.get(job.id)?.(result);
    this.resolvers.delete(job.id);
  }
}
