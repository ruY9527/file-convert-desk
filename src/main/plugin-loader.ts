/**
 * v3.0 阶段 3：轻量本地插件加载器。
 * 安全铁律：
 * 1. 仅扫描 userData/plugins/ 下子目录中的 plugin.json；
 * 2. 新发现插件一律 disabled，仅用户在「设置 → 插件」显式信任后才加载；
 * 3. 加载、convert、postProcess 全部 try/catch + 超时隔离，单插件崩溃绝不拖垮主程序；
 * 4. 提供「安全模式一键禁用全部插件」。
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  ConverterPlugin, PluginConfigField, PluginConfigFieldType, PluginConfigValue,
  PluginConfigValues, PluginDescriptor, PluginHealthStats, PluginManifest, PluginKind,
  PostProcessorContext, PostProcessorPlugin
} from '../types/plugin';

export const PLUGIN_API_VERSION = '1';
export const PLUGIN_TIMEOUT_MS = 8000;
const MAX_PLUGINS = 50;
const VALID_KINDS: PluginKind[] = ['post-processor', 'converter'];
const CONFIG_FIELD_TYPES: PluginConfigFieldType[] = ['string', 'number', 'boolean', 'select'];

export type PluginModule = PostProcessorPlugin | ConverterPlugin;
export type ModuleLoader = (entryPath: string) => unknown;

/* ========== v3.7 阶段 4：插件运行健康统计（主进程内存态） ========== */

const pluginHealthStats = new Map<string, PluginHealthStats>();

/** 记录一次插件运行（成功/失败与耗时），返回更新后的统计 */
export function recordPluginRun(
  pluginId: string,
  ok: boolean,
  durationMs: number,
  error?: string,
  now: Date = new Date()
): PluginHealthStats {
  const safeDuration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
  const prev = pluginHealthStats.get(pluginId) ?? {
    pluginId, calls: 0, succeeded: 0, failed: 0, totalMs: 0, avgMs: 0
  };
  const next: PluginHealthStats = {
    ...prev,
    calls: prev.calls + 1,
    succeeded: prev.succeeded + (ok ? 1 : 0),
    failed: prev.failed + (ok ? 0 : 1),
    totalMs: Math.round((prev.totalMs + safeDuration) * 100) / 100,
    avgMs: 0,
    lastRunAt: now.toISOString()
  };
  next.avgMs = next.calls > 0 ? Number((next.totalMs / next.calls).toFixed(2)) : 0;
  if (ok) {
    // 成功调用保留最近一次错误信息（便于排查曾出现过的问题）
    next.lastError = prev.lastError;
  } else if (error) {
    next.lastError = error.slice(0, 300);
  }
  if (next.lastError === undefined) delete next.lastError;
  pluginHealthStats.set(pluginId, next);
  return next;
}

export function getPluginHealthStats(): Record<string, PluginHealthStats> {
  const out: Record<string, PluginHealthStats> = {};
  for (const [id, stats] of pluginHealthStats) out[id] = { ...stats };
  return out;
}

export function getPluginHealth(pluginId: string): PluginHealthStats | undefined {
  const stats = pluginHealthStats.get(pluginId);
  return stats ? { ...stats } : undefined;
}

/** 清空内存中的插件健康统计（测试或手动重置使用） */
export function resetPluginHealthStats(): void {
  pluginHealthStats.clear();
}

export function getPluginsDir(userDataDir: string): string {
  return path.join(userDataDir, 'plugins');
}

export function getPluginStatePath(userDataDir: string): string {
  return path.join(userDataDir, 'plugins-state.json');
}

/** 读取显式启用的插件 ID 集合；文件不存在时为空（默认全部禁用） */
export function loadEnabledPluginIds(userDataDir: string): Set<string> {
  try {
    const file = getPluginStatePath(userDataDir);
    if (!fs.existsSync(file)) return new Set();
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const list = Array.isArray(parsed?.enabled) ? parsed.enabled : [];
    return new Set(list.filter((id: unknown): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function saveEnabledPluginIds(userDataDir: string, enabled: Set<string>): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(getPluginStatePath(userDataDir), JSON.stringify({
    schemaVersion: 1,
    enabled: Array.from(enabled).sort()
  }, null, 2), 'utf-8');
}

/** 校验单个配置值是否符合字段声明（类型 / 范围 / 下拉选项） */
export function isValidPluginConfigValue(field: PluginConfigField, value: unknown): value is PluginConfigValue {
  if (field.type === 'string') return typeof value === 'string' && value.length <= 2000;
  if (field.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    if (field.min !== undefined && value < field.min) return false;
    if (field.max !== undefined && value > field.max) return false;
    return true;
  }
  if (field.type === 'boolean') return typeof value === 'boolean';
  if (field.type === 'select') {
    return typeof value === 'string' && !!field.options?.some(option => option.value === value);
  }
  return false;
}

/** 纯函数：清洗 plugin.json 中的 configSchema（丢弃非法字段，最多 30 项） */
export function normalizePluginConfigSchema(raw: unknown): PluginConfigField[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const fields: PluginConfigField[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const src = item as Record<string, unknown>;
    if (typeof src.key !== 'string' || !/^[a-zA-Z0-9_.-]{1,60}$/.test(src.key) || seen.has(src.key)) continue;
    if (typeof src.label !== 'string' || !src.label.trim()) continue;
    if (typeof src.type !== 'string' || !CONFIG_FIELD_TYPES.includes(src.type as PluginConfigFieldType)) continue;
    const type = src.type as PluginConfigFieldType;
    const field: PluginConfigField = { key: src.key, label: src.label.trim().slice(0, 80), type };
    if (type === 'select') {
      const options = Array.isArray(src.options)
        ? src.options.slice(0, 50).flatMap(option => {
          if (!option || typeof option !== 'object') return [];
          const opt = option as Record<string, unknown>;
          if (typeof opt.value !== 'string') return [];
          return [{
            value: opt.value.slice(0, 100),
            label: typeof opt.label === 'string' && opt.label.trim()
              ? opt.label.trim().slice(0, 80)
              : opt.value.slice(0, 80)
          }];
        })
        : [];
      if (options.length === 0) continue;
      field.options = options;
    }
    if (src.default !== undefined && isValidPluginConfigValue(field, src.default)) {
      field.default = src.default;
    }
    if (typeof src.description === 'string') field.description = src.description.slice(0, 200);
    if (typeof src.placeholder === 'string') field.placeholder = src.placeholder.slice(0, 80);
    if (typeof src.min === 'number' && Number.isFinite(src.min)) field.min = src.min;
    if (typeof src.max === 'number' && Number.isFinite(src.max)) field.max = src.max;
    if (typeof src.step === 'number' && Number.isFinite(src.step) && src.step > 0) field.step = src.step;
    seen.add(field.key);
    fields.push(field);
  }
  return fields.length > 0 ? fields : undefined;
}

/** 纯函数：按 configSchema 规范化配置值（非法值回退默认值 / 类型兜底） */
export function sanitizePluginConfig(
  schema: PluginConfigField[] | undefined,
  raw: unknown
): PluginConfigValues {
  const result: PluginConfigValues = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  for (const field of schema || []) {
    const candidate = src[field.key];
    if (isValidPluginConfigValue(field, candidate)) {
      result[field.key] = candidate;
      continue;
    }
    if (field.default !== undefined && isValidPluginConfigValue(field, field.default)) {
      result[field.key] = field.default;
      continue;
    }
    if (field.type === 'number') result[field.key] = 0;
    else if (field.type === 'boolean') result[field.key] = false;
    else if (field.type === 'select') result[field.key] = field.options?.[0]?.value || '';
    else result[field.key] = '';
  }
  return result;
}

/** 严格校验 plugin.json 清单；返回 null 表示不合法 */
export function normalizeManifest(raw: unknown): PluginManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  if (typeof src.id !== 'string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(src.id)) return null;
  if (typeof src.name !== 'string' || !src.name.trim()) return null;
  if (typeof src.version !== 'string' || !src.version.trim()) return null;
  if (src.apiVersion !== PLUGIN_API_VERSION) return null;
  if (typeof src.kind !== 'string' || !VALID_KINDS.includes(src.kind as PluginKind)) return null;
  if (typeof src.entry !== 'string' || !src.entry.trim()) return null;
  // 禁止绝对路径与路径穿越
  const entry = src.entry.trim();
  if (path.isAbsolute(entry) || entry.split(/[\\/]/).includes('..')) return null;
  const configSchema = normalizePluginConfigSchema(src.configSchema);
  return {
    id: src.id,
    name: src.name.trim().slice(0, 80),
    version: src.version.trim().slice(0, 40),
    apiVersion: src.apiVersion,
    kind: src.kind as PluginKind,
    entry,
    description: typeof src.description === 'string' ? src.description.slice(0, 300) : undefined,
    ...(configSchema ? { configSchema } : {})
  };
}

/* ========== v3.4：插件 configSchema 配置持久化（userData/plugin-configs.json） ========== */

export function getPluginConfigsPath(userDataDir: string): string {
  return path.join(userDataDir, 'plugin-configs.json');
}

export function loadPluginConfigs(userDataDir: string): Record<string, PluginConfigValues> {
  try {
    const file = getPluginConfigsPath(userDataDir);
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const configs = parsed?.configs;
    if (!configs || typeof configs !== 'object' || Array.isArray(configs)) return {};
    const result: Record<string, PluginConfigValues> = {};
    for (const [id, values] of Object.entries(configs)) {
      if (!/^[a-zA-Z0-9._-]{1,80}$/.test(id)) continue;
      if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
      result[id] = { ...(values as PluginConfigValues) };
    }
    return result;
  } catch {
    return {};
  }
}

export function savePluginConfigs(userDataDir: string, configs: Record<string, PluginConfigValues>): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(getPluginConfigsPath(userDataDir), JSON.stringify({
    schemaVersion: 1,
    configs
  }, null, 2), 'utf-8');
}

export function getPluginConfig(userDataDir: string, descriptor: PluginDescriptor): PluginConfigValues {
  return sanitizePluginConfig(descriptor.configSchema, loadPluginConfigs(userDataDir)[descriptor.id]);
}

export function setPluginConfig(
  userDataDir: string,
  id: string,
  values: unknown
): PluginDescriptor[] {
  const descriptor = scanPlugins(userDataDir).find(item => item.id === id);
  if (!descriptor || descriptor.error) throw new Error('插件不存在或清单无效');
  const configs = loadPluginConfigs(userDataDir);
  configs[id] = sanitizePluginConfig(descriptor.configSchema, values);
  savePluginConfigs(userDataDir, configs);
  return scanPlugins(userDataDir);
}

/**
 * 扫描 userData/plugins/，返回全部发现的插件；新发现插件默认 enabled: false。
 * 此函数绝不加载插件代码，只有显式 enabled 的插件才会在执行阶段被 require。
 */
export function scanPlugins(userDataDir: string): PluginDescriptor[] {
  const dir = getPluginsDir(userDataDir);
  const enabledIds = loadEnabledPluginIds(userDataDir);
  const savedConfigs = loadPluginConfigs(userDataDir);
  if (!fs.existsSync(dir)) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const descriptors: PluginDescriptor[] = [];
  for (const entry of entries.slice(0, MAX_PLUGINS)) {
    if (!entry.isDirectory()) continue;
    const pluginDir = path.join(dir, entry.name);
    const manifestPath = path.join(pluginDir, 'plugin.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const manifest = normalizeManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf-8')));
      if (!manifest) {
        descriptors.push({
          id: `invalid-${entry.name}`, name: entry.name, version: '', apiVersion: '',
          kind: 'post-processor', entry: '', dir: pluginDir, enabled: false,
          error: 'plugin.json 清单不合法或 apiVersion 不受支持'
        });
        continue;
      }
      descriptors.push({
        ...manifest,
        dir: pluginDir,
        enabled: enabledIds.has(manifest.id),
        config: sanitizePluginConfig(manifest.configSchema, savedConfigs[manifest.id])
      });
    } catch {
      descriptors.push({
        id: `invalid-${entry.name}`, name: entry.name, version: '', apiVersion: '',
        kind: 'post-processor', entry: '', dir: pluginDir, enabled: false,
        error: 'plugin.json 解析失败'
      });
    }
  }
  return descriptors.map(descriptor => {
    const health = pluginHealthStats.get(descriptor.id);
    return health ? { ...descriptor, health: { ...health } } : descriptor;
  });
}

/** 显式启用/禁用单个插件；只有用户确认风险提示后才应传入 enabled: true */
export function setPluginEnabled(userDataDir: string, id: string, enabled: boolean): PluginDescriptor[] {
  const current = loadEnabledPluginIds(userDataDir);
  if (enabled) current.add(id);
  else current.delete(id);
  saveEnabledPluginIds(userDataDir, current);
  return scanPlugins(userDataDir);
}

/** 安全模式：一键禁用全部插件 */
export function disableAllPlugins(userDataDir: string): PluginDescriptor[] {
  saveEnabledPluginIds(userDataDir, new Set());
  return scanPlugins(userDataDir);
}

/** 为异步调用附加超时保护 */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} 超时（${timeoutMs}ms）`)), timeoutMs);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      err => { clearTimeout(timer); reject(err); }
    );
  });
}

/** 仅加载已显式启用的插件模块；任何异常返回 null，绝不抛出 */
export function loadEnabledPlugin(
  descriptor: PluginDescriptor,
  loader: ModuleLoader = p => require(p)
): PluginModule | null {
  if (!descriptor.enabled || descriptor.error) return null;
  try {
    const entryPath = path.resolve(descriptor.dir, descriptor.entry);
    const root = path.resolve(descriptor.dir) + path.sep;
    if (!entryPath.startsWith(root) || !fs.existsSync(entryPath) || !fs.statSync(entryPath).isFile()) return null;
    const loaded = loader(entryPath);
    if (!loaded || typeof loaded !== 'object') return null;
    const mod = loaded as Record<string, unknown>;
    if (descriptor.kind === 'post-processor' && typeof mod.onAfterConvert === 'function') {
      return mod as unknown as PostProcessorPlugin;
    }
    if (descriptor.kind === 'converter' && typeof mod.convert === 'function') {
      return mod as unknown as ConverterPlugin;
    }
    return null;
  } catch {
    return null;
  }
}

export interface PluginRunResult {
  pluginId: string;
  ok: boolean;
  error?: string;
}

/** 执行所有已启用 post-processor 插件；单个插件异常/超时被隔离，不影响其他插件或主流程 */
export async function runEnabledPostProcessors(
  userDataDir: string,
  ctx: PostProcessorContext,
  log: (message: string) => void = () => {},
  loader?: ModuleLoader,
  timeoutMs: number = PLUGIN_TIMEOUT_MS
): Promise<PluginRunResult[]> {
  const results: PluginRunResult[] = [];
  for (const descriptor of scanPlugins(userDataDir)) {
    if (!descriptor.enabled || descriptor.kind !== 'post-processor') continue;
    const mod = loadEnabledPlugin(descriptor, loader);
    if (!mod || !('onAfterConvert' in mod)) {
      recordPluginRun(descriptor.id, false, 0, '插件加载失败或接口不匹配');
      results.push({ pluginId: descriptor.id, ok: false, error: '插件加载失败或接口不匹配' });
      continue;
    }
    const startedAt = Date.now();
    try {
      const config = getPluginConfig(userDataDir, descriptor);
      await withTimeout(mod.onAfterConvert({ ...ctx, config }), timeoutMs, `插件 ${descriptor.id}`);
      recordPluginRun(descriptor.id, true, Date.now() - startedAt);
      results.push({ pluginId: descriptor.id, ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      recordPluginRun(descriptor.id, false, Date.now() - startedAt, msg);
      log(`插件 ${descriptor.id} 执行失败（已隔离）：${msg}`);
      results.push({ pluginId: descriptor.id, ok: false, error: msg });
    }
  }
  return results;
}

/** 按 inputExtensions 匹配已启用的 converter 插件（接口预留，默认无插件时不产生任何影响） */
export function findEnabledConverter(
  userDataDir: string,
  inputPath: string,
  targetFormat: string,
  loader?: ModuleLoader
): ConverterPlugin | null {
  const ext = path.extname(inputPath).toLowerCase();
  for (const descriptor of scanPlugins(userDataDir)) {
    if (!descriptor.enabled || descriptor.kind !== 'converter') continue;
    const mod = loadEnabledPlugin(descriptor, loader);
    if (!mod || !('convert' in mod)) continue;
    if (mod.inputExtensions.map(e => e.toLowerCase()).includes(ext)
      && mod.targetFormats.includes(targetFormat as never)) {
      return mod;
    }
  }
  return null;
}
