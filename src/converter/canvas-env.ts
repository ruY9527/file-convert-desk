/**
 * 按需加载 @napi-rs/canvas，并补齐 pdfjs-dist 在 Node 环境下渲染所需的全局类型。
 * pdfjs-dist 的 page.render() 会直接引用全局 Path2D / DOMMatrix / ImageData，
 * 若不注入会在 Electron 主进程报 "Path2D is not defined"。
 * 仅在真正需要栅格化 PDF 时加载，不影响冷启动。
 */
import type * as CanvasModule from '@napi-rs/canvas';

let canvasPromise: Promise<typeof CanvasModule> | null = null;

export function ensureCanvasGlobals(): Promise<typeof CanvasModule> {
  if (!canvasPromise) {
    canvasPromise = (async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const canvas = require('@napi-rs/canvas') as typeof CanvasModule;
      const g = globalThis as unknown as Record<string, unknown>;
      if (!g.Path2D) g.Path2D = canvas.Path2D;
      if (!g.DOMMatrix) g.DOMMatrix = canvas.DOMMatrix;
      if (!g.ImageData) g.ImageData = canvas.ImageData;
      return canvas;
    })();
  }
  return canvasPromise;
}
