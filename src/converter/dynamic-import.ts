/**
 * 在 CommonJS 编译产物中执行真正的原生动态 import()。
 *
 * TypeScript 以 module: "commonjs" 编译时，会把 `await import('x')` 降级为
 * `Promise.resolve().then(() => require('x'))`。在 Electron 28 内置 Node 18.18.2
 * 中，require('pdfjs-dist') 会因 pdf.mjs 是 ESM 而抛出 ERR_REQUIRE_ESM；
 * 原生 import() 则可正常加载。这里通过函数构造器绕过 TS 降级，仅用于主进程/Worker。
 */
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const nativeImport = new Function('specifier', 'return import(specifier)') as <T = unknown>(
  specifier: string
) => Promise<T>;

export function importEsm<T = unknown>(specifier: string): Promise<T> {
  return nativeImport<T>(specifier);
}

/**
 * 主进程/Worker 按需加载 pdfjs-dist：
 * - Node 22 / Jest 环境可直接 require（且能被 jest.mock 正常拦截）；
 * - Electron 28 内置 Node 18 对 ESM 版 pdf.mjs 抛 ERR_REQUIRE_ESM，回退原生 import()；
 * - Jest vm 沙箱会拒绝 require ESM，但 Node 22 的真实内置 module.createRequire 可同步加载，
 *   避免多测试文件在同一进程中重复动态 import 时命中已销毁的 vm 上下文。
 */
export function loadPdfJs(): Promise<typeof import('pdfjs-dist')> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return Promise.resolve(require('pdfjs-dist') as typeof import('pdfjs-dist'));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    // Jest vm 沙箱的 Error 与外层 realm 不同，不能直接 instanceof Error
    const message = String((error as { message?: unknown })?.message || '');
    // Electron 28 内置 Node 18 抛 ERR_REQUIRE_ESM；Jest CJS 沙箱加载 pdf.mjs 抛 import.meta SyntaxError
    if (code === 'ERR_REQUIRE_ESM' || message.includes('import.meta')) {
      const getBuiltinModule = (process as unknown as {
        getBuiltinModule?: (id: string) => unknown;
      }).getBuiltinModule;
      if (typeof getBuiltinModule === 'function') {
        try {
          const nativeModule = getBuiltinModule('module') as {
            createRequire: (filename: string) => NodeRequire;
          };
          const nativeRequire = nativeModule.createRequire(__filename);
          return Promise.resolve(nativeRequire('pdfjs-dist') as typeof import('pdfjs-dist'));
        } catch {
          // 继续回退原生动态 import
        }
      }
      return importEsm<typeof import('pdfjs-dist')>('pdfjs-dist');
    }
    return Promise.reject(error);
  }
}
