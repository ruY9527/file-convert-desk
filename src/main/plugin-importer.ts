/**
 * v3.4 阶段 4：本地插件一键导入（.zip / 目录）。
 * 安全红线：
 * - .zip 逐条校验 Zip Slip（复用 archive-service 的 isSafeZipEntry）与条目/解压体积上限；
 * - 目录导入拒绝符号链接，逐文件限制数量与总大小；
 * - 必须包含合法 plugin.json 且入口文件位于插件目录内；
 * - 导入后强制默认禁用，需用户在设置页显式信任启用。
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  MAX_ZIP_ENTRIES, MAX_ZIP_UNCOMPRESSED_BYTES, isSafeZipEntry, shouldSkipZipEntry
} from './archive-service';
import {
  getPluginsDir, normalizeManifest, scanPlugins, setPluginEnabled
} from './plugin-loader';
import type { PluginDescriptor } from '../types/plugin';

const PLUGIN_IMPORT_TEMP_PREFIX = 'fcd-plugin-import-';
const MAX_ZIP_INPUT_BYTES = 100 * 1024 * 1024;

interface ZipEntryLike {
  name: string;
  dir: boolean;
  unsafeOriginalName?: string;
  async(type: 'nodebuffer'): Promise<Buffer>;
}

function makeImportTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), PLUGIN_IMPORT_TEMP_PREFIX));
}

/** 仅清理本服务创建的导入临时目录（位于 os.tmpdir 下且前缀匹配） */
function cleanupImportTempDir(dir: string): void {
  if (!dir) return;
  const base = path.basename(path.resolve(dir));
  if (!base.startsWith(PLUGIN_IMPORT_TEMP_PREFIX)) return;
  if (path.resolve(path.dirname(path.resolve(dir))) !== path.resolve(os.tmpdir())) return;
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
}

/** 递归复制目录内容（已在上层完成路径与大小校验） */
function copyDirContents(sourceDir: string, targetDir: string): void {
  fs.mkdirSync(targetDir, { recursive: true });
  const stack: { src: string; rel: string }[] = [{ src: sourceDir, rel: '' }];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const entries = fs.readdirSync(current.src, { withFileTypes: true });
    for (const entry of entries) {
      const srcPath = path.join(current.src, entry.name);
      const rel = current.rel ? path.join(current.rel, entry.name) : entry.name;
      if (entry.isSymbolicLink()) throw new Error('插件目录不支持符号链接');
      if (entry.isDirectory()) {
        stack.push({ src: srcPath, rel });
        continue;
      }
      if (!entry.isFile()) continue;
      const destPath = path.resolve(targetDir, rel);
      const root = path.resolve(targetDir) + path.sep;
      if (!destPath.startsWith(root)) throw new Error(`插件包含越界路径：${rel}`);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/** 校验暂存目录清单与入口文件，随后安装到 userData/plugins/<id>/ 并强制默认禁用 */
function installStagedPlugin(userDataDir: string, stagingDir: string): PluginDescriptor {
  const manifestPath = path.join(stagingDir, 'plugin.json');
  if (!fs.existsSync(manifestPath)) throw new Error('插件缺少 plugin.json');
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  } catch {
    throw new Error('plugin.json 解析失败');
  }
  const manifest = normalizeManifest(raw);
  if (!manifest) throw new Error('plugin.json 清单不合法或 apiVersion 不受支持');
  const entryPath = path.resolve(stagingDir, manifest.entry);
  const stagingRoot = path.resolve(stagingDir) + path.sep;
  if (!entryPath.startsWith(stagingRoot)) throw new Error('插件入口路径越界');
  if (!fs.existsSync(entryPath) || !fs.statSync(entryPath).isFile()) {
    throw new Error(`插件入口文件不存在：${manifest.entry}`);
  }

  const pluginsDir = getPluginsDir(userDataDir);
  fs.mkdirSync(pluginsDir, { recursive: true });
  const targetDir = path.resolve(pluginsDir, manifest.id);
  if (!targetDir.startsWith(path.resolve(pluginsDir) + path.sep)) {
    throw new Error('插件 ID 不合法');
  }
  if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });
  copyDirContents(stagingDir, targetDir);

  // 无论此前是否存在同名启用记录，导入后一律默认禁用
  setPluginEnabled(userDataDir, manifest.id, false);
  const installed = scanPlugins(userDataDir).find(item => item.id === manifest.id);
  if (!installed) throw new Error('插件导入后校验失败');
  return installed;
}

/** 从 .zip 压缩包一键导入插件（支持 plugin.json 位于根目录或单一顶层目录） */
export async function importPluginFromZip(
  userDataDir: string,
  zipPath: string
): Promise<PluginDescriptor> {
  if (!zipPath || !fs.existsSync(zipPath)) throw new Error('找不到插件压缩包');
  const stat = fs.statSync(zipPath);
  if (!stat.isFile()) throw new Error('插件压缩包路径不是文件');
  if (stat.size > MAX_ZIP_INPUT_BYTES) throw new Error('插件压缩包体积过大（上限 100MB）');

  const tempRoot = makeImportTempDir();
  try {
    const JSZip = (await import('jszip')).default;
    let zip: { files: Record<string, unknown> };
    try {
      zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    } catch {
      throw new Error('插件压缩包无法解析');
    }
    const entries = Object.values(zip.files) as ZipEntryLike[];
    if (entries.length > MAX_ZIP_ENTRIES + 100) throw new Error('插件压缩包条目数量超过上限');

    const normalized: { rawName: string; entry: ZipEntryLike }[] = [];
    for (const entry of entries) {
      if (entry.dir) continue;
      const rawName = (entry.unsafeOriginalName || entry.name || '').replace(/\\/g, '/');
      if (!isSafeZipEntry(rawName, tempRoot)) {
        throw new Error(`插件压缩包包含不安全路径：${rawName}`);
      }
      normalized.push({ rawName, entry });
    }

    const manifestCandidates = normalized
      .filter(item => path.posix.basename(item.rawName) === 'plugin.json'
        && !item.rawName.startsWith('__MACOSX/'))
      .sort((a, b) => a.rawName.split('/').length - b.rawName.split('/').length);
    if (manifestCandidates.length === 0) throw new Error('插件压缩包缺少 plugin.json');
    const manifestName = manifestCandidates[0].rawName;
    const rootPrefix = manifestName.slice(0, manifestName.length - 'plugin.json'.length);

    const stagingDir = path.join(tempRoot, 'staging');
    fs.mkdirSync(stagingDir, { recursive: true });
    let totalBytes = 0;
    let writtenCount = 0;
    for (const item of normalized) {
      if (shouldSkipZipEntry(item.rawName, item.entry.dir)) continue;
      if (rootPrefix && !item.rawName.startsWith(rootPrefix)) continue;
      const relative = rootPrefix ? item.rawName.slice(rootPrefix.length) : item.rawName;
      if (!relative) continue;
      writtenCount += 1;
      if (writtenCount > MAX_ZIP_ENTRIES) throw new Error('插件压缩包文件数量超过上限');
      const content = await item.entry.async('nodebuffer');
      totalBytes += content.length;
      if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) throw new Error('插件解压体积超过上限');
      const target = path.resolve(stagingDir, relative);
      if (!target.startsWith(path.resolve(stagingDir) + path.sep)) {
        throw new Error(`插件压缩包包含不安全路径：${item.rawName}`);
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    return installStagedPlugin(userDataDir, stagingDir);
  } finally {
    cleanupImportTempDir(tempRoot);
  }
}

/** 从本地插件目录一键导入（必须直接包含 plugin.json） */
export async function importPluginFromDir(
  userDataDir: string,
  sourceDir: string
): Promise<PluginDescriptor> {
  if (!sourceDir || !fs.existsSync(sourceDir)) throw new Error('找不到插件目录');
  const sourceRoot = path.resolve(sourceDir);
  if (!fs.statSync(sourceRoot).isDirectory()) throw new Error('请选择插件目录');
  if (!fs.existsSync(path.join(sourceRoot, 'plugin.json'))) {
    throw new Error('插件目录缺少 plugin.json');
  }

  const tempRoot = makeImportTempDir();
  try {
    const stagingDir = path.join(tempRoot, 'staging');
    fs.mkdirSync(stagingDir, { recursive: true });
    let fileCount = 0;
    let totalBytes = 0;
    const walk = (dir: string, relBase: string): void => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
        const absPath = path.join(dir, entry.name);
        const rel = relBase ? path.join(relBase, entry.name) : entry.name;
        if (entry.isSymbolicLink()) throw new Error('插件目录不支持符号链接');
        if (entry.isDirectory()) {
          walk(absPath, rel);
          continue;
        }
        if (!entry.isFile()) continue;
        const size = fs.statSync(absPath).size;
        fileCount += 1;
        totalBytes += size;
        if (fileCount > MAX_ZIP_ENTRIES) throw new Error('插件目录文件数量超过上限');
        if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) throw new Error('插件目录体积超过上限');
        const dest = path.resolve(stagingDir, rel);
        if (!dest.startsWith(path.resolve(stagingDir) + path.sep)) {
          throw new Error(`插件目录包含不安全路径：${rel}`);
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(absPath, dest);
      }
    };
    walk(sourceRoot, '');
    return installStagedPlugin(userDataDir, stagingDir);
  } finally {
    cleanupImportTempDir(tempRoot);
  }
}
