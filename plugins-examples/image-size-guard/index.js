/**
 * image-size-guard：v3.0 post-processor 示范插件。
 * 当输出文件旁存在同名 *_assets/ 目录时，巡检超过 2MB 的图片并通过 ctx.logger 输出告警。
 * 只读巡检，绝不修改或删除任何图片。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_THRESHOLD_BYTES = 2 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.svg']);

/** 定位与 outputPath 同名的 *_assets 目录（优先 <stem>_assets，其次 <所在目录名>_assets） */
function resolveAssetsDir(outputPath) {
  const dir = path.dirname(outputPath);
  const stem = path.basename(outputPath, path.extname(outputPath));
  const candidates = [
    path.join(dir, `${stem}_assets`),
    path.join(dir, `${path.basename(dir)}_assets`)
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) return candidate;
    } catch { /* 忽略失效候选 */ }
  }
  return null;
}

/** 返回超过阈值的图片列表（供单测直接调用） */
function findOversizedImages(assetsDir, thresholdBytes = DEFAULT_THRESHOLD_BYTES) {
  if (!assetsDir || !fs.existsSync(assetsDir)) return [];
  const results = [];
  let entries;
  try {
    entries = fs.readdirSync(assetsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
    const fullPath = path.join(assetsDir, entry.name);
    try {
      const size = fs.statSync(fullPath).size;
      if (size > thresholdBytes) results.push({ name: entry.name, size, path: fullPath });
    } catch { /* 跳过被并发移除的文件 */ }
  }
  return results;
}

function formatBytes(size) {
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

/** 将插件配置的 MB 阈值转换为字节；非法/缺失时回退默认 2MB */
function resolveThresholdBytes(config) {
  const mb = config && typeof config.thresholdMb === 'number' ? config.thresholdMb : NaN;
  if (!Number.isFinite(mb) || mb <= 0) return DEFAULT_THRESHOLD_BYTES;
  return Math.round(mb * 1024 * 1024);
}

async function onAfterConvert(ctx) {
  const assetsDir = resolveAssetsDir(ctx.outputPath);
  if (!assetsDir) return;
  const thresholdBytes = resolveThresholdBytes(ctx.config);
  const thresholdLabel = `${Number((thresholdBytes / (1024 * 1024)).toFixed(3))}MB`;
  const oversized = findOversizedImages(assetsDir, thresholdBytes);
  for (const item of oversized) {
    ctx.logger(`[image-size-guard] 告警：${item.name} 超过 ${thresholdLabel}（${formatBytes(item.size)}），建议压缩后再分发`);
  }
}

module.exports = { onAfterConvert, resolveAssetsDir, findOversizedImages, resolveThresholdBytes, DEFAULT_THRESHOLD_BYTES };
