/**
 * v4.8 阶段 3：合规交付封包中心（Delivery Packager）。
 * 100% 离线、零新增依赖：将一组待交付文件一键打包为标准 .zip，
 * 自动内置 SHA256SUMS.txt、MANIFEST.json、INDEX.md 与可选 Pre-flight 合规报告。
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';
import {
  formatPreflightHtml,
  formatPreflightMarkdown,
  PreflightAuditOptions,
  PreflightReport,
  runPreflightAudit
} from './preflight-audit';

export interface DeliveryManifestItem {
  fileName: string;
  sizeBytes: number;
  sha256: string;
}

export interface DeliveryManifest {
  packageName: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
  files: DeliveryManifestItem[];
  preflightSummary?: {
    high: number;
    medium: number;
    low: number;
    passed: number;
  };
}

export interface DeliveryPackOptions {
  inputPaths: string[];
  outputZipPath: string;
  packageName?: string;
  includePreflightReport?: boolean;
  preflightOptions?: PreflightAuditOptions;
}

export interface DeliveryPackResult {
  outputZipPath: string;
  manifest: DeliveryManifest;
  preflightReport?: PreflightReport;
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function safeEntryName(fileName: string, used: Set<string>): string {
  const clean = fileName.replace(/[\\/:*?"<>|]/g, '_') || 'file';
  if (!used.has(clean)) {
    used.add(clean);
    return clean;
  }
  const ext = path.extname(clean);
  const base = path.basename(clean, ext);
  for (let i = 1; i < 10000; i += 1) {
    const candidate = `${base} (${i})${ext}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  throw new Error('封包文件名冲突过多');
}

/** 生成包含 SHA256SUMS.txt / MANIFEST.json / INDEX.md / 可选合规报告的交付 ZIP */
export async function buildDeliveryPackage(options: DeliveryPackOptions): Promise<DeliveryPackResult> {
  if (!options.inputPaths || options.inputPaths.length === 0) {
    throw new Error('请至少提供一个待封包文件');
  }
  const outZip = path.resolve(options.outputZipPath);
  const packageName = options.packageName?.trim() || path.basename(outZip, path.extname(outZip));
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const items: DeliveryManifestItem[] = [];
  const existingPaths: string[] = [];

  for (const raw of options.inputPaths) {
    const filePath = path.resolve(raw);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new Error(`找不到待封包文件：${filePath}`);
    }
    const buf = fs.readFileSync(filePath);
    const entryName = safeEntryName(path.basename(filePath), usedNames);
    zip.file(entryName, buf);
    items.push({
      fileName: entryName,
      sizeBytes: buf.length,
      sha256: sha256Buffer(buf)
    });
    existingPaths.push(filePath);
  }

  let preflightReport: PreflightReport | undefined;
  if (options.includePreflightReport !== false) {
    preflightReport = await runPreflightAudit(existingPaths, options.preflightOptions);
    zip.file('preflight-report.md', formatPreflightMarkdown(preflightReport));
    zip.file('preflight-report.html', formatPreflightHtml(preflightReport));
  }

  const totalBytes = items.reduce((acc, i) => acc + i.sizeBytes, 0);
  const manifest: DeliveryManifest = {
    packageName,
    createdAt: new Date().toISOString(),
    fileCount: items.length,
    totalBytes,
    files: items,
    ...(preflightReport
      ? {
          preflightSummary: {
            high: preflightReport.highCount,
            medium: preflightReport.mediumCount,
            low: preflightReport.lowCount,
            passed: preflightReport.passedFiles
          }
        }
      : {})
  };

  const shaLines = items.map(i => `${i.sha256}  ${i.fileName}`).join('\n') + '\n';
  const indexLines = [
    `# ${packageName} — 交付清单`,
    '',
    `- 生成时间：${manifest.createdAt}`,
    `- 文件数量：${manifest.fileCount}`,
    `- 总体积：${totalBytes} bytes`,
    ...(manifest.preflightSummary
      ? [`- 合规体检：通过 ${manifest.preflightSummary.passed} 个 · 高 ${manifest.preflightSummary.high} · 中 ${manifest.preflightSummary.medium} · 低 ${manifest.preflightSummary.low}`]
      : []),
    '',
    '| 文件名 | 大小 (B) | SHA-256 |',
    '| --- | ---: | --- |',
    ...items.map(i => `| ${i.fileName} | ${i.sizeBytes} | \`${i.sha256.slice(0, 16)}…\` |`)
  ].join('\n');

  zip.file('SHA256SUMS.txt', shaLines);
  zip.file('MANIFEST.json', JSON.stringify(manifest, null, 2));
  zip.file('INDEX.md', indexLines);

  const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.mkdirSync(path.dirname(outZip), { recursive: true });
  fs.writeFileSync(outZip, zipBuf);

  return { outputZipPath: outZip, manifest, preflightReport };
}
