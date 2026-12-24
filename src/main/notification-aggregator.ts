/**
 * v3.3 阶段 4：批量完成聚合系统通知。
 * 用 1500ms 防抖窗口把同批次（manual / watch-folder / scheduler / project）的
 * 成功 / 失败 / 已取消事件合并为 1 条通知，避免 50 个文件弹出 50 条系统通知。
 */
export type BatchTerminalStatus = 'completed' | 'failed' | 'cancelled';

export interface BatchEvent {
  jobId: string;
  status: BatchTerminalStatus;
  source?: string;
}

export interface BatchSummary {
  success: number;
  failed: number;
  cancelled: number;
  total: number;
}

export const DEFAULT_AGGREGATION_WINDOW_MS = 1500;

export interface NotificationAggregatorOptions {
  windowMs?: number;
  notify: (summary: BatchSummary) => void;
  /** 可选：注入定时器便于单测（默认 setTimeout / clearTimeout） */
  timers?: {
    set: (fn: () => void, ms: number) => unknown;
    clear: (handle: unknown) => void;
  };
}

const DEFAULT_TIMERS = {
  set: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>)
};

export class NotificationAggregator {
  private readonly windowMs: number;
  private readonly timers: NonNullable<NotificationAggregatorOptions['timers']>;
  private readonly notify: (summary: BatchSummary) => void;
  private timer: unknown = null;
  private counts = { success: 0, failed: 0, cancelled: 0 };

  constructor(options: NotificationAggregatorOptions) {
    this.windowMs = options.windowMs ?? DEFAULT_AGGREGATION_WINDOW_MS;
    this.notify = options.notify;
    this.timers = options.timers || DEFAULT_TIMERS;
  }

  /** 记录一条终态事件并重置聚合窗口 */
  record(event: BatchEvent): void {
    if (event.status === 'completed') this.counts.success++;
    else if (event.status === 'failed') this.counts.failed++;
    else if (event.status === 'cancelled') this.counts.cancelled++;
    else return;
    this.schedule();
  }

  /** 立即汇总并发送（若窗口内有事件） */
  flush(): void {
    this.clearTimer();
    const { success, failed, cancelled } = this.counts;
    this.counts = { success: 0, failed: 0, cancelled: 0 };
    const total = success + failed + cancelled;
    if (total > 0) this.notify({ success, failed, cancelled, total });
  }

  /** 退出前丢弃未到期的聚合窗口，避免残留定时器 */
  dispose(): void {
    this.clearTimer();
    this.counts = { success: 0, failed: 0, cancelled: 0 };
  }

  private schedule(): void {
    this.clearTimer();
    this.timer = this.timers.set(() => this.flush(), this.windowMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
  }
}
