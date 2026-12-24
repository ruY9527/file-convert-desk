/**
 * sha256-checksum：v3.0 post-processor 示范插件。
 * 仅使用 Node 内置 crypto，生成与 GNU sha256sum 兼容的 <outputFile>.sha256：
 *   "<64位十六进制>  <basename>\n"
 * 适合财务 / 法务档案留存与完整性存证。
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/** 生成 sha256sum 兼容的一行校验文本（供单测直接调用） */
function formatChecksumLine(hexDigest, fileName) {
  return `${hexDigest.toLowerCase()}  ${path.basename(fileName)}\n`;
}

/** 计算文件 SHA-256 十六进制摘要 */
function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function onAfterConvert(ctx) {
  if (!fs.existsSync(ctx.outputPath) || !fs.statSync(ctx.outputPath).isFile()) return;
  const digest = await computeFileSha256(ctx.outputPath);
  const checksumPath = `${ctx.outputPath}.sha256`;
  fs.writeFileSync(checksumPath, formatChecksumLine(digest, ctx.outputPath), 'utf-8');
  ctx.logger(`[sha256-checksum] 已生成 ${path.basename(checksumPath)}`);
}

module.exports = { onAfterConvert, computeFileSha256, formatChecksumLine };
