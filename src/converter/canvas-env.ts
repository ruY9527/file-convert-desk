/**
 * 按需加载 @napi-rs/canvas，并补齐 pdfjs-dist 在 Node 环境下渲染所需的全局类型。
 * pdfjs-dist 的 page.render() 会直接引用全局 Path2D / DOMMatrix / ImageData，
 * 若不注入会在 Electron 主进程报 "Path2D is not defined"。
 * 仅在真正需要栅格化 PDF 时加载，不影响冷启动。
 */
import type * as CanvasModule from '@napi-rs/canvas';

let canvasPromise: Promise<typeof CanvasModule> | null = null;

type GlobalTarget = Record<string, unknown>;

function injectCanvasGlobals(target: GlobalTarget, canvas: typeof CanvasModule): void {
  if (!target.Path2D) target.Path2D = canvas.Path2D;
  if (!target.DOMMatrix) target.DOMMatrix = canvas.DOMMatrix;
  if (!target.ImageData) target.ImageData = canvas.ImageData;
}

export function ensureCanvasGlobals(): Promise<typeof CanvasModule> {
  if (!canvasPromise) {
    canvasPromise = (async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const canvas = require('@napi-rs/canvas') as typeof CanvasModule;
      injectCanvasGlobals(globalThis as unknown as GlobalTarget, canvas);
      // Jest/Node 22：若 pdfjs 通过真实内置 module.createRequire 在宿主 realm 加载，
      // 其全局对象与测试 vm 上下文不同，需要同步注入宿主 realm 的全局构造函数
      const getBuiltinModule = (process as unknown as {
        getBuiltinModule?: (id: string) => unknown;
      }).getBuiltinModule;
      if (typeof getBuiltinModule === 'function') {
        try {
          const vm = getBuiltinModule('vm') as {
            runInThisContext?: (code: string) => unknown;
          };
          const hostGlobal = vm.runInThisContext?.('globalThis') as GlobalTarget | undefined;
          if (hostGlobal && hostGlobal !== (globalThis as unknown as GlobalTarget)) {
            injectCanvasGlobals(hostGlobal, canvas);
          }
        } catch {
          // 无法访问宿主 realm 时忽略：标准 Node/Electron 主进程本就共享同一全局对象
        }
      }
      return canvas;
    })();
  }
  return canvasPromise;
}
