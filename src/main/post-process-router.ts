/**
 * 转换成功后的统一后处理分发：脚本钩子 + 已显式启用的插件。
 * 从主入口抽离，保持 src/main/index.ts 收敛于 200~250 行。
 */
import { runPostProcessHook } from './hook-runner';
import { runEnabledPostProcessors } from './plugin-loader';
import { logger } from './logger';
import { loadSettings } from './settings-store';

export function dispatchPostProcess(
  userDataDir: string,
  inputPath: string,
  outputPath: string,
  targetFormat: string
): void {
  const hook = loadSettings(userDataDir).postProcessHook;
  if (hook?.enabled) {
    void runPostProcessHook(
      hook, outputPath, inputPath, targetFormat,
      message => logger.info(userDataDir, message)
    );
  }
  // 仅执行用户显式启用的 post-processor 插件，异常/超时均内部隔离
  void runEnabledPostProcessors(
    userDataDir,
    {
      inputPath,
      outputPath,
      targetFormat: targetFormat as never,
      logger: message => logger.info(userDataDir, message)
    },
    message => logger.info(userDataDir, message)
  );
}
