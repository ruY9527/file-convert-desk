import * as path from 'path';
import { ConversionOptions, ConversionResult, ConversionProgress, FileFormat } from '../types';

export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
export type JobSource = 'manual' | 'watch-folder' | 'mini-window' | 'scheduler' | 'project';

export interface SourceFingerprint {
  mtimeMs: number;
  size: number;
}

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
  /** v3.2：规范化去重键（路径 + 目标格式 + 关键选项签名） */
  dedupKey: string;
  /** v3.2：源文件指纹，供历史记录写入 sourceMtimeMs/sourceSize */
  sourceFingerprint?: SourceFingerprint;
  /** v3.2：后台自动化静默去重命中标记（命中项不新入队） */
  skippedAsDuplicate?: boolean;
}

export interface JobQueueSnapshot {
  jobs: ConversionJob[];
  paused: boolean;
  counts: {
    running: number;
    pending: number;
    completed: number;
    failed: number;
    cancelled: number;
  };
}

/** v3.2 去重键输入：纳入所有会改变转换结果的关键参数，防误伤 */
export interface DedupKeyInput {
  inputPath: string;
  targetFormat: FileFormat;
  outputDir?: string;
  pageRanges?: string;
  ocrEnabled?: boolean;
  ocrLang?: string;
  pdfTheme?: string;
  pageOrientation?: string;
  redactEnabled?: boolean;
}

/**
 * 规范化路径：Windows 统一分隔符且大小写不敏感，POSIX 保留大小写。
 * 传入 platform 便于跨平台单元测试（默认 process.platform）。
 */
export function normalizeDedupPath(inputPath: string, platform: NodeJS.Platform = process.platform): string {
  const resolved = path.resolve(inputPath);
  return platform === 'win32' ? resolved.replace(/\//g, '\\').toLowerCase() : resolved;
}

/** 计算任务去重键：关键参数任一变化即视为不同任务，正常放行 */
export function computeJobDedupKey(input: DedupKeyInput, platform: NodeJS.Platform = process.platform): string {
  const normalizedPath = normalizeDedupPath(input.inputPath, platform);
  const optionsSig = JSON.stringify({
    d: input.outputDir ? normalizeDedupPath(input.outputDir, platform) : '',
    p: (input.pageRanges || '').trim(),
    o: input.ocrEnabled ? (input.ocrLang || 'default') : '',
    t: input.pdfTheme || '',
    r: input.pageOrientation || '',
    x: input.redactEnabled ? 1 : 0
  });
  return `${normalizedPath}|${input.targetFormat}|${optionsSig}`;
}

/** 从 ConversionOptions 提取去重相关字段 */
export function dedupKeyFromOptions(inputPath: string, options: ConversionOptions, platform?: NodeJS.Platform): string {
  return computeJobDedupKey({
    inputPath,
    targetFormat: options.targetFormat,
    outputDir: options.outputDir,
    pageRanges: options.pageRanges,
    ocrEnabled: options.ocrEnabled,
    ocrLang: options.ocrLang,
    pdfTheme: options.pdfTheme,
    pageOrientation: options.pageOrientation,
    redactEnabled: (options as ConversionOptions & { redactEnabled?: boolean }).redactEnabled
  }, platform);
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
  /** v3.2：源文件指纹（写入历史时用于近期已完成软提醒校验） */
  sourceFingerprint?: SourceFingerprint;
}

export interface SubmitOptions {
  /** 是否允许同 dedupKey 的活跃任务重复入队；不传时后台来源默认 false，手动来源默认 true */
  allowDuplicate?: boolean;
}

export interface SubmitResult {
  jobId: string;
  done: Promise<ConversionResult>;
  job: ConversionJob;
  duplicate: boolean;
  existingJob?: ConversionJob;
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
/** v3.2：纯百分比更新节流广播间隔 */
const SNAPSHOT_THROTTLE_MS = 150;
/** v3.2：内存中已完成任务上限，超出时淘汰最早记录（完整历史已落盘 history.json） */
const MAX_FINISHED_JOBS = 200;
/** 后台自动化来源：默认严格静默去重，绝不弹窗打扰 */
const BACKGROUND_SOURCES: ReadonlySet<JobSource> = new Set(['watch-folder', 'scheduler', 'project']);

/**
 * 统一转换任务队列：并发控制（1/2/4）、超时保护 + 心跳续期、取消、崩溃重启。
 * v3.2 增强：规范化去重、暂停/恢复派发、置顶插队、批量取消/清理、200 条上限淘汰、
 * 状态跃迁即时 + 纯进度 150ms 节流快照广播。
 */
export class JobQueue {
  private readonly jobs = new Map<string, ConversionJob>();
  private readonly pending: ConversionJob[] = [];
  private readonly active = new Map<string, ActiveRun>();
  private readonly ticker: NodeJS.Timeout;
  private readonly defaultTimeoutMs: number;
  private maxConcurrency: number;
  private seq = 0;
  private pausedState = false;
  private snapshotTimer?: NodeJS.Timeout;

  constructor(
    private readonly workerFactory: WorkerFactory,
    private readonly renderPdf: PdfRenderer,
    options: {
      maxConcurrency?: number;
      defaultTimeoutMs?: number;
      onJobUpdate?: (job: ConversionJob) => void;
      onSnapshot?: (snapshot: JobQueueSnapshot) => void;
      onSuccess?: (job: ConversionJob, result: ConversionResult) => void;
    } = {}
  ) {
    this.maxConcurrency = options.maxConcurrency ?? 2;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.onJobUpdate = options.onJobUpdate;
    this.onSnapshot = options.onSnapshot;
    this.onSuccess = options.onSuccess;
    this.ticker = setInterval(() => this.checkTimeouts(), TICK_MS);
    this.ticker.unref?.();
  }

  private onJobUpdate?: (job: ConversionJob) => void;
  private onSnapshot?: (snapshot: JobQueueSnapshot) => void;
  private onSuccess?: (job: ConversionJob, result: ConversionResult) => void;

  get concurrency(): number {
    return this.maxConcurrency;
  }

  get paused(): boolean {
    return this.pausedState;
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

  /** 当前任务队列快照（含计数与暂停状态），返回浅拷贝避免渲染层直接改内部对象 */
  getSnapshot(): JobQueueSnapshot {
    const jobs = Array.from(this.jobs.values()).map(job => ({ ...job }));
    const counts = { running: 0, pending: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const job of jobs) counts[job.status] += 1;
    return { jobs, paused: this.pausedState, counts };
  }

  /** 在 pending / running 中查找相同去重键的任务 */
  findActiveDuplicate(dedupKey: string): ConversionJob | undefined {
    for (const job of this.jobs.values()) {
      if ((job.status === 'pending' || job.status === 'running') && job.dedupKey === dedupKey) {
        return job;
      }
    }
    return undefined;
  }

  /** 提交任务并返回该任务的最终 ConversionResult */
  submit(spec: SubmitJobSpec, options: SubmitOptions = {}): SubmitResult {
    const dedupKey = dedupKeyFromOptions(spec.inputPath, spec.options);
    const allowDuplicate = BACKGROUND_SOURCES.has(spec.source)
      ? options.allowDuplicate === true
      : options.allowDuplicate !== false;

    if (!allowDuplicate) {
      const existing = this.findActiveDuplicate(dedupKey);
      if (existing) {
        // 后台来源静默去重：不新入队、不弹窗，仅记 info 日志并立即结算 done 避免调用方悬挂
        console.info(`[JobQueue] skip duplicate from ${spec.source}: ${spec.inputPath} (active=${existing.id})`);
        return {
          jobId: existing.id,
          done: Promise.resolve({ success: false, skippedAsDuplicate: true, error: '队列中已有相同转换' }),
          job: existing,
          duplicate: true,
          existingJob: existing
        };
      }
    }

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
      createdAt: Date.now(),
      dedupKey,
      sourceFingerprint: spec.sourceFingerprint
    };
    this.jobs.set(jobId, job);
    let resolveDone!: (result: ConversionResult) => void;
    const done = new Promise<ConversionResult>(resolve => { resolveDone = resolve; });
    this.pending.push(job);
    this.resolvers.set(jobId, resolveDone);
    this.emit(job, true);
    this.pump();
    return { jobId, done, job, duplicate: false };
  }

  private resolvers = new Map<string, (result: ConversionResult) => void>();

  /** 将 pending 任务移至队列头部；非 pending 返回 false */
  movePendingToFront(jobId: string): boolean {
    const idx = this.pending.findIndex(item => item.id === jobId);
    if (idx < 0) return false;
    if (idx > 0) {
      const [job] = this.pending.splice(idx, 1);
      this.pending.unshift(job);
    }
    this.broadcastSnapshot();
    return true;
  }

  /** 暂停派发新任务；运行中的 Worker 不受影响，不强杀 */
  pause(): void {
    this.pausedState = true;
    this.broadcastSnapshot();
  }

  /** 恢复派发并立即 pump */
  resume(): void {
    this.pausedState = false;
    this.pump();
    this.broadcastSnapshot();
  }

  /** 批量取消所有 pending 任务并返回取消数量 */
  cancelAllPending(): number {
    const items = this.pending.splice(0);
    for (const job of items) {
      if (job.status === 'pending') {
        this.finish(job, { success: false, error: '已取消' }, 'cancelled');
      }
    }
    return items.length;
  }

  /** 清理内存中已完成/失败/取消的任务，并对超额已完成任务做上限淘汰 */
  clearFinished(): number {
    let removed = 0;
    for (const [id, job] of Array.from(this.jobs.entries())) {
      if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
        this.jobs.delete(id);
        this.resolvers.delete(id);
        removed += 1;
      }
    }
    this.broadcastSnapshot();
    return removed;
  }

  /** 已完成任务超过上限时淘汰最早记录（完整历史已落盘 history.json） */
  pruneOldFinished(max: number = MAX_FINISHED_JOBS): number {
    const completed = Array.from(this.jobs.values())
      .filter(job => job.status === 'completed')
      .sort((a, b) => (a.finishedAt ?? a.createdAt) - (b.finishedAt ?? b.createdAt));
    const excess = completed.length - max;
    if (excess <= 0) return 0;
    for (const job of completed.slice(0, excess)) {
      this.jobs.delete(job.id);
      this.resolvers.delete(job.id);
    }
    return excess;
  }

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
    if (this.snapshotTimer) clearTimeout(this.snapshotTimer);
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

  /**
   * immediate=true 用于状态跃迁（入队/启动/完成/取消/控制类操作）立即推送；
   * 纯百分比进度按 150ms 节流合并，避免并发任务导致渲染层高频抖动。
   */
  private emit(job: ConversionJob, immediate = false): void {
    this.onJobUpdate?.({ ...job });
    if (immediate) this.broadcastSnapshot();
    else this.scheduleSnapshot();
  }

  private broadcastSnapshot(): void {
    if (this.snapshotTimer) {
      clearTimeout(this.snapshotTimer);
      this.snapshotTimer = undefined;
    }
    try { this.onSnapshot?.(this.getSnapshot()); } catch { /* 快照推送绝不影响队列运行 */ }
  }

  private scheduleSnapshot(): void {
    if (this.snapshotTimer) return;
    this.snapshotTimer = setTimeout(() => {
      this.snapshotTimer = undefined;
      this.broadcastSnapshot();
    }, SNAPSHOT_THROTTLE_MS);
    this.snapshotTimer.unref?.();
  }

  private pump(): void {
    if (this.pausedState) return;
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
    this.emit(job, true);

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
      this.emit(job, true);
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
    this.emit(job, true);
    if (status === 'completed') this.pruneOldFinished();
    if (status === 'completed' && result.success) {
      try { this.onSuccess?.(job, result); } catch { /* 后处理钩子绝不影响转换结果 */ }
    }
    this.resolvers.get(job.id)?.(result);
    this.resolvers.delete(job.id);
  }
}
