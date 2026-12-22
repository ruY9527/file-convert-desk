import * as path from 'path';
import { utilityProcess } from 'electron';
import { Worker } from 'worker_threads';
import { WorkerFactory, WorkerHandle } from './job-queue';

const WORKER_FILE = path.join(__dirname, 'converter-worker.js');

/** Electron utilityProcess.fork 优先；spawn 前缓存消息避免丢失 */
function electronWorker(): WorkerHandle {
  const child = utilityProcess.fork(WORKER_FILE);
  let ready = false;
  const buffered: unknown[] = [];
  const messageHandlers: ((message: unknown) => void)[] = [];
  const exitHandlers: ((code: number) => void)[] = [];

  child.on('message', message => messageHandlers.forEach(handler => handler(message)));
  child.on('exit', code => exitHandlers.forEach(handler => handler(code)));
  child.on('spawn', () => {
    ready = true;
    while (buffered.length > 0) child.postMessage(buffered.shift());
  });

  return {
    postMessage(message) {
      if (ready) child.postMessage(message);
      else buffered.push(message);
    },
    onMessage(handler) { messageHandlers.push(handler); },
    onExit(handler) { exitHandlers.push(handler); },
    terminate() { child.kill(); }
  };
}

/** 纯 Node 回退（无 Electron utilityProcess 时） */
function nodeWorker(): WorkerHandle {
  const worker = new Worker(WORKER_FILE);
  return {
    postMessage(message) { worker.postMessage(message); },
    onMessage(handler) { worker.on('message', handler); },
    onExit(handler) { worker.on('exit', handler); },
    terminate() { void worker.terminate(); }
  };
}

export function createWorkerFactory(): WorkerFactory {
  return typeof utilityProcess?.fork === 'function' ? electronWorker : nodeWorker;
}
