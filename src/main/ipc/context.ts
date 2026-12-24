import { BrowserWindow } from 'electron';
import { FileConverter } from '../../converter';
import { AppSettings, Locale, ScheduledTaskRule } from '../../types';
import { Translator } from '../../i18n';
import { JobQueue } from '../job-queue';
import { MiniWindow } from '../mini-window';

/**
 * 主进程各 IPC 注册模块的共享依赖上下文。
 * 由 src/main/index.ts 统一构造并注入，模块之间不互相 import，避免循环引用。
 */
export interface IpcContext {
  getMainWindow: () => BrowserWindow | null;
  converter: FileConverter;
  jobQueue: JobQueue;
  miniWindow: MiniWindow;
  getLocale: () => Locale;
  setLocale: (locale: Locale) => void;
  t: Translator;
  applyThemeMode: (mode: AppSettings['themeMode']) => void;
  refreshTrayMenu: () => void;
  startScheduler: (rules: ScheduledTaskRule[]) => void;
  /** 启动瞬间 settings.json 是否存在（在任何写盘前捕获，用于判定全新安装） */
  hadSettingsAtStartup: () => boolean;
}
