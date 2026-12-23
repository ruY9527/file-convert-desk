import { ConversionOptions, ConversionResult, HtmlToPdfRenderer } from '../types';
import { FileConverter } from '../converter';
import { WorkerMessage } from './job-queue';

/** 兼容 Electron utilityProcess（process.parentPort）与 worker_threads（parentPort） */
interface WorkerChannel {
  postMessage(message: unknown): void;
  onMessage(handler: (message: WorkerMessage) => void): void;
}

interface RawPort {
  postMessage(m: unknown): void;
  on(e: 'message', cb: (m: unknown) => void): void;
}

/**
 * Electron utilityProcess 的 process.parentPort 以 MessageEvent（{ data, ports }）包裹消息，
 * worker_threads 的 parentPort 则直接投递原始消息；统一解包后再交给业务处理。
 */
function unwrapMessage(raw: unknown): WorkerMessage {
  if (raw && typeof raw === 'object' && 'data' in raw && !('type' in raw)) {
    return (raw as { data: WorkerMessage }).data;
  }
  return raw as WorkerMessage;
}

function bindPort(port: RawPort): WorkerChannel {
  return {
    postMessage: m => port.postMessage(m),
    onMessage: cb => port.on('message', raw => cb(unwrapMessage(raw)))
  };
}

function getChannel(): WorkerChannel {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const wt = require('worker_threads') as { parentPort?: RawPort };
    if (wt.parentPort) return bindPort(wt.parentPort);
  } catch {
    // 非 worker_threads 环境，回退 utilityProcess
  }
  const pp = (process as unknown as { parentPort?: RawPort }).parentPort;
  if (pp) return bindPort(pp);
  throw new Error('当前环境不支持 Worker 消息通道');
}

function hasWorkerChannel(): boolean {
  if ((process as unknown as { parentPort?: unknown }).parentPort) return true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return !!(require('worker_threads') as { parentPort?: unknown }).parentPort;
  } catch {
    return false;
  }
}

const HEARTBEAT_MS = 5000;

class CancelledError extends Error {
  constructor() { super('已取消'); }
}

export function startConverterWorker(channel: WorkerChannel = getChannel()): void {
  const cancelled = new Set<string>();
  const pendingPdf = new Map<string, { resolve: (buffer: Buffer) => void; reject: (error: Error) => void }>();

  let activeJobId: string | null = null;

  const renderViaMain: HtmlToPdfRenderer = async (html: string, options?: ConversionOptions) => {
    const jobId = activeJobId;
    if (!jobId) throw new Error('缺少任务标识');
    if (cancelled.has(jobId)) throw new CancelledError();
    return new Promise<Buffer>((resolve, reject) => {
      pendingPdf.set(jobId, { resolve, reject });
      channel.postMessage({ type: 'render-pdf', jobId, html, options });
    });
  };

  channel.onMessage(async msg => {
    if (!msg || !msg.jobId) return;
    switch (msg.type) {
      case 'cancel':
        cancelled.add(msg.jobId);
        {
          const waiting = pendingPdf.get(msg.jobId);
          if (waiting) {
            pendingPdf.delete(msg.jobId);
            waiting.reject(new CancelledError());
          }
        }
        break;
      case 'render-pdf-result':
        {
          const waiting = pendingPdf.get(msg.jobId);
          if (waiting) {
            pendingPdf.delete(msg.jobId);
            waiting.resolve(Buffer.from(msg.pdfBase64 || '', 'base64'));
          }
        }
        break;
      case 'render-pdf-error':
        {
          const waiting = pendingPdf.get(msg.jobId);
          if (waiting) {
            pendingPdf.delete(msg.jobId);
            waiting.reject(new Error(msg.error || 'PDF 渲染失败'));
          }
        }
        break;
      case 'convert': {
        if (activeJobId) {
          channel.postMessage({
            type: 'done',
            jobId: msg.jobId,
            result: { success: false, error: 'Worker 正忙，请稍后重试' }
          });
          return;
        }
        activeJobId = msg.jobId;
        cancelled.delete(msg.jobId);
        // 心跳续期：长任务/OCR 期间持续上报，避免被主进程超时误杀
        const heartbeat = setInterval(() => {
          if (activeJobId === msg.jobId) channel.postMessage({ type: 'heartbeat', jobId: msg.jobId });
        }, HEARTBEAT_MS);

        try {
          const converter = new FileConverter(renderViaMain);
          const result: ConversionResult = await converter.convert(msg.inputPath || '', msg.options || { targetFormat: 'pdf' }, progress => {
            if (cancelled.has(msg.jobId)) throw new CancelledError();
            channel.postMessage({ type: 'progress', jobId: msg.jobId, progress });
          });
          channel.postMessage({ type: cancelled.has(msg.jobId) ? 'cancelled' : 'done', jobId: msg.jobId, result });
        } catch (error) {
          channel.postMessage({
            type: cancelled.has(msg.jobId) || error instanceof CancelledError ? 'cancelled' : 'done',
            jobId: msg.jobId,
            result: { success: false, error: error instanceof Error ? error.message : '转换失败' }
          });
        } finally {
          clearInterval(heartbeat);
          pendingPdf.delete(msg.jobId);
          cancelled.delete(msg.jobId);
          activeJobId = null;
        }
        break;
      }
    }
  });
}

/** 作为 utilityProcess / worker_threads 入口时自动启动；被测试以模块导入且无通道时不启动 */
if (hasWorkerChannel()) {
  startConverterWorker();
}
