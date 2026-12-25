/**
 * v4.0 阶段 1：外发前合规与质量体检中心（Pre-flight Audit）。
 * 100% 离线、零外部依赖：复用既有 redact-service / pdf-form / pdf-tools / text-encoding，
 * 检测敏感隐私信息、PDF 隐藏元数据与未展平表单、CSV 公式注入风险与图片 EXIF 提醒。
 */
import * as fs from 'fs';
import * as path from 'path';
import { scanSensitiveText } from './redact-service';
import { inspectPdfForm } from './pdf-form';
import { getPdfMetadata } from './pdf-tools';
import { readTextWithEncoding } from './text-encoding';
import { extractDocText } from './doc-text';
import { escapeFormulaCell } from './pdf-form';
import { detectOfficeMetaFormat, inspectOfficeMetadata, stripOfficeMetadata } from './office-metadata';

export type PreflightSeverity = 'high' | 'medium' | 'low';
export type PreflightExportFormat = 'md' | 'html' | 'json';
export type PreflightProfileId = 'general' | 'legal' | 'finance' | 'dev-secrets';

export interface PreflightAuditOptions {
  profile?: PreflightProfileId;
  customKeywords?: string[];
}

export interface PreflightFinding {
  filePath: string;
  fileName: string;
  severity: PreflightSeverity;
  code:
    | 'sensitive-data'
    | 'secret-leak'
    | 'custom-keyword'
    | 'pdf-unflattened-form'
    | 'pdf-metadata'
    | 'pdf-dangerous-link'
    | 'office-metadata'
    | 'csv-formula-injection'
    | 'image-exif-risk'
    | 'empty-file'
    | 'scan-error';
  message: string;
  count?: number;
  fixHint: string;
}

export interface PreflightReport {
  scannedAt: string;
  profile?: PreflightProfileId;
  totalFiles: number;
  passedFiles: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  findings: PreflightFinding[];
}

export interface PreflightSafeFixResult {
  outputDir: string;
  fixedFiles: string[];
  skippedFiles: string[];
  actions: Array<{ fileName: string; action: string; outputPath: string }>;
  errors: string[];
}

const TEXT_EXTS = new Set(['.txt', '.md', '.markdown', '.html', '.htm', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.srt', '.vtt']);
const OFFICE_DOC_EXTS = new Set(['.docx', '.xlsx', '.pptx', '.epub', '.odt', '.ods', '.odp', '.rtf']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const DEFAULT_RULES = { phone: true, 'id-card': true, email: true, 'bank-card': true, ip: false };
const DANGEROUS_URI_RE = /(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/gi;
const MAX_SCAN_CHARS = 200_000;

export const PREFLIGHT_PROFILES: Record<PreflightProfileId, {
  rules: typeof DEFAULT_RULES;
  keywords: string[];
  checkSecrets: boolean;
}> = {
  general: {
    rules: { ...DEFAULT_RULES },
    keywords: [],
    checkSecrets: false
  },
  legal: {
    rules: { ...DEFAULT_RULES },
    keywords: ['机密', '绝密', '内部资料', '保密协议', 'CONFIDENTIAL', 'STRICTLY CONFIDENTIAL'],
    checkSecrets: false
  },
  finance: {
    rules: { ...DEFAULT_RULES, 'bank-card': true },
    keywords: ['纳税人识别号', '开户行', '银行账号', '财务报表', '工资表'],
    checkSecrets: false
  },
  'dev-secrets': {
    rules: { ...DEFAULT_RULES, ip: true },
    keywords: ['INTERNAL_ONLY'],
    checkSecrets: true
  }
};

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bghp_[A-Za-z0-9]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g
];

/** 纯字面量统计敏感关键词命中次数（大小写不敏感，免疫 ReDoS） */
export function countKeywordHits(text: string, keywords: string[]): { keyword: string; count: number }[] {
  const low = text.toLowerCase();
  const hits: { keyword: string; count: number }[] = [];
  for (const raw of keywords) {
    const kw = raw.trim();
    if (!kw) continue;
    const needle = kw.toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = low.indexOf(needle, idx)) !== -1) {
      count += 1;
      idx += needle.length;
    }
    if (count > 0) hits.push({ keyword: kw, count });
  }
  return hits;
}

/** 扫描常见 API Key / 私钥头泄漏 */
export function countSecretLeaks(text: string): number {
  let total = 0;
  for (const pat of SECRET_PATTERNS) {
    pat.lastIndex = 0;
    const m = text.match(pat);
    if (m) total += m.length;
  }
  return total;
}

function escapeHtml(text: string): string {
  return (text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 检测 CSV / TSV 中以 = + - @ 开头的潜在公式注入单元格 */
export function countFormulaInjectionCells(text: string): number {
  let count = 0;
  for (const line of text.split(/\r?\n/)) {
    for (const raw of line.split(/[,\t]/)) {
      const cell = raw.replace(/^"|"$/g, '');
      if (/^[=+\-@]/.test(cell)) count += 1;
    }
  }
  return count;
}

/** 检测 JPEG 是否包含 APP1 (EXIF/XMP) 元数据段 */
export function hasJpegExifMarker(buf: Buffer): boolean {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return false;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    if (marker === 0xda) break; // SOS
    if (marker === 0xe1) return true; // APP1 EXIF/XMP
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2) break;
    offset += 2 + len;
  }
  return false;
}

/** 检测 PNG 是否包含 eXIf / tEXt / iTXt / zTXt 元数据块 */
export function hasPngMetadataChunk(buf: Buffer): boolean {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 16 || !buf.subarray(0, 8).equals(sig)) return false;
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    if (type === 'eXIf' || type === 'tEXt' || type === 'iTXt' || type === 'zTXt') return true;
    if (type === 'IEND') break;
    const next = offset + 12 + length;
    if (next <= offset) break;
    offset = next;
  }
  return false;
}

/** 检测 WebP 是否包含 EXIF / XMP 元数据块 */
export function hasWebpMetadataChunk(buf: Buffer): boolean {
  if (buf.length < 16) return false;
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WEBP') {
    return false;
  }
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'EXIF' || chunkId === 'XMP ') return true;
    const padded = chunkSize + (chunkSize % 2);
    const next = offset + 8 + padded;
    if (next <= offset) break;
    offset = next;
  }
  return false;
}

/** 无损移除 JPEG 中的 APP1 (EXIF/XMP) 段 */
function stripJpegApp1Segments(buf: Buffer): Buffer {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) {
      parts.push(buf.subarray(offset));
      break;
    }
    const marker = buf[offset + 1];
    if (marker === 0xda) {
      parts.push(buf.subarray(offset));
      break;
    }
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2 || offset + 2 + len > buf.length) {
      parts.push(buf.subarray(offset));
      break;
    }
    if (marker !== 0xe1) {
      parts.push(buf.subarray(offset, offset + 2 + len));
    }
    offset += 2 + len;
  }
  return Buffer.concat(parts);
}

/** 无损移除 PNG 中的 eXIf / tEXt / iTXt / zTXt 块 */
function stripPngMetadataChunks(buf: Buffer): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 16 || !buf.subarray(0, 8).equals(sig)) return buf;
  const parts: Buffer[] = [buf.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > buf.length || chunkEnd <= offset) break;
    if (type !== 'eXIf' && type !== 'tEXt' && type !== 'iTXt' && type !== 'zTXt') {
      parts.push(buf.subarray(offset, chunkEnd));
    }
    offset = chunkEnd;
    if (type === 'IEND') break;
  }
  return Buffer.concat(parts);
}

/** 扫描 PDF 原始字节中的潜在危险外链协议（javascript:/vbscript:/data:text/html） */
export function countPdfDangerousLinks(rawBytes: Buffer): number {
  const sample = rawBytes.subarray(0, 2_000_000).toString('latin1');
  const matches = sample.match(DANGEROUS_URI_RE);
  return matches ? matches.length : 0;
}

/** 批量执行离线外发前合规体检（支持行业场景模板与自定义敏感词） */
export async function runPreflightAudit(
  inputPaths: string[],
  options?: PreflightAuditOptions
): Promise<PreflightReport> {
  const profileId: PreflightProfileId = options?.profile && options.profile in PREFLIGHT_PROFILES
    ? options.profile
    : 'general';
  const profile = PREFLIGHT_PROFILES[profileId];
  const keywords = Array.from(new Set([
    ...profile.keywords,
    ...((options?.customKeywords || []).map(k => k.trim()).filter(Boolean))
  ]));

  const findings: PreflightFinding[] = [];
  const filesWithIssues = new Set<string>();

  const pushFinding = (f: PreflightFinding) => {
    findings.push(f);
    filesWithIssues.add(f.filePath);
  };

  const scanTextExtras = (filePath: string, fileName: string, text: string) => {
    if (profile.checkSecrets) {
      const secretCount = countSecretLeaks(text);
      if (secretCount > 0) {
        pushFinding({
          filePath, fileName, severity: 'high', code: 'secret-leak',
          message: `检测到 ${secretCount} 处疑似 API Key / 私钥泄漏`,
          count: secretCount,
          fixHint: '立即移除或轮换密钥后再外发'
        });
      }
    }
    if (keywords.length > 0) {
      const kwHits = countKeywordHits(text, keywords);
      if (kwHits.length > 0) {
        const total = kwHits.reduce((acc, h) => acc + h.count, 0);
        pushFinding({
          filePath, fileName, severity: 'medium', code: 'custom-keyword',
          message: `命中敏感关键词：${kwHits.map(h => `${h.keyword}(${h.count})`).join('、')}`,
          count: total,
          fixHint: '请确认上述敏感标识是否允许外发'
        });
      }
    }
  };

  for (const raw of inputPaths || []) {
    const filePath = path.resolve(raw);
    const fileName = path.basename(filePath);
    try {
      if (!fs.existsSync(filePath)) {
        pushFinding({
          filePath, fileName, severity: 'low', code: 'scan-error',
          message: '文件不存在或无法访问', fixHint: '确认文件路径'
        });
        continue;
      }
      const stat = fs.statSync(filePath);
      if (stat.size === 0) {
        pushFinding({
          filePath, fileName, severity: 'low', code: 'empty-file',
          message: '文件大小为 0 字节', fixHint: '检查是否为空文件'
        });
        continue;
      }

      const ext = path.extname(filePath).toLowerCase();

      if (ext === '.pdf') {
        try {
          const meta = await getPdfMetadata(filePath);
          const populated = [meta.author, meta.creator, meta.producer, meta.keywords, meta.subject]
            .filter(v => typeof v === 'string' && v.trim().length > 0);
          if (populated.length > 0) {
            pushFinding({
              filePath, fileName, severity: 'medium', code: 'pdf-metadata',
              message: `包含 ${populated.length} 项隐藏元数据（作者/创建工具/关键词等）`,
              count: populated.length,
              fixHint: 'PDF 工具箱 → 元数据 → 清空隐私元数据'
            });
          }
        } catch { /* ignore encrypted or malformed */ }

        try {
          const form = await inspectPdfForm(filePath);
          if (form.fields.length > 0) {
            pushFinding({
              filePath, fileName, severity: 'high', code: 'pdf-unflattened-form',
              message: `存在 ${form.fields.length} 个未展平的可编辑表单字段，外发后可能被篡改`,
              count: form.fields.length,
              fixHint: 'PDF 工具箱 → PDF 表单 → 勾选 Flatten 展平保存'
            });
          }
        } catch { /* ignore */ }

        try {
          const rawBytes = fs.readFileSync(filePath);
          const dangerCount = countPdfDangerousLinks(rawBytes);
          if (dangerCount > 0) {
            pushFinding({
              filePath, fileName, severity: 'high', code: 'pdf-dangerous-link',
              message: `检测到 ${dangerCount} 处潜在危险协议链接（javascript:/vbscript:/data:text/html）`,
              count: dangerCount,
              fixHint: '请核查并移除可疑链接后再外发'
            });
          }
        } catch { /* ignore */ }

        try {
          const extracted = await extractDocText(filePath);
          const pdfText = (extracted.text || '').slice(0, MAX_SCAN_CHARS);
          if (pdfText) {
            const matches = scanSensitiveText(pdfText, profile.rules);
            if (matches.length > 0) {
              pushFinding({
                filePath, fileName, severity: 'high', code: 'sensitive-data',
                message: `PDF 正文检测到 ${matches.length} 处疑似敏感隐私信息（手机号/身份证/邮箱/银行卡）`,
                count: matches.length,
                fixHint: '使用「隐私脱敏」或 PDF 涂黑功能处理后再外发'
              });
            }
            scanTextExtras(filePath, fileName, pdfText);
          }
        } catch { /* ignore encrypted or scanned PDF */ }
      } else if (OFFICE_DOC_EXTS.has(ext)) {
        if (detectOfficeMetaFormat(filePath)) {
          try {
            const meta = await inspectOfficeMetadata(filePath);
            if (meta.populatedFields.length > 0) {
              pushFinding({
                filePath, fileName, severity: 'medium', code: 'office-metadata',
                message: `包含 ${meta.populatedFields.length} 项隐藏元数据（${meta.populatedFields.join('、')}）`,
                count: meta.populatedFields.length,
                fixHint: '使用「安全修复副本」或 fcd meta strip 清空隐藏元数据'
              });
            }
          } catch { /* ignore malformed archive */ }
        }
        try {
          const extracted = await extractDocText(filePath);
          const docText = (extracted.text || '').slice(0, MAX_SCAN_CHARS);
          if (docText) {
            const matches = scanSensitiveText(docText, profile.rules);
            if (matches.length > 0) {
              pushFinding({
                filePath, fileName, severity: 'high', code: 'sensitive-data',
                message: `文档正文检测到 ${matches.length} 处疑似敏感隐私信息（手机号/身份证/邮箱/银行卡）`,
                count: matches.length,
                fixHint: '使用「隐私脱敏」生成脱敏副本后再外发'
              });
            }
            scanTextExtras(filePath, fileName, docText);
          }
        } catch { /* ignore malformed office doc */ }
      } else if (IMAGE_EXTS.has(ext)) {
        if (ext === '.jpg' || ext === '.jpeg') {
          const head = fs.readFileSync(filePath).subarray(0, 65536);
          if (hasJpegExifMarker(head)) {
            pushFinding({
              filePath, fileName, severity: 'medium', code: 'image-exif-risk',
              message: '检测到 EXIF/XMP 元数据段（可能包含拍摄设备或 GPS 位置）',
              fixHint: '文档工具 → 图片批处理（自动清除 EXIF/GPS）或使用安全修复副本'
            });
          }
        } else if (ext === '.png') {
          const head = fs.readFileSync(filePath).subarray(0, 262144);
          if (hasPngMetadataChunk(head)) {
            pushFinding({
              filePath, fileName, severity: 'low', code: 'image-exif-risk',
              message: '检测到 PNG 元数据块（eXIf/tEXt/iTXt/zTXt）',
              fixHint: '使用「安全修复副本」无损剥离 PNG 元数据'
            });
          }
        } else if (ext === '.webp') {
          const head = fs.readFileSync(filePath).subarray(0, 262144);
          if (hasWebpMetadataChunk(head)) {
            pushFinding({
              filePath, fileName, severity: 'medium', code: 'image-exif-risk',
              message: '检测到 WebP EXIF/XMP 元数据段',
              fixHint: '文档工具 → 图片批处理重编码清除元数据'
            });
          }
        }
      } else if (TEXT_EXTS.has(ext)) {
        const text = readTextWithEncoding(filePath).slice(0, MAX_SCAN_CHARS);
        const matches = scanSensitiveText(text, profile.rules);
        if (matches.length > 0) {
          pushFinding({
            filePath, fileName, severity: 'high', code: 'sensitive-data',
            message: `检测到 ${matches.length} 处疑似敏感隐私信息（手机号/身份证/邮箱/银行卡）`,
            count: matches.length,
            fixHint: '使用「隐私脱敏」生成脱敏副本后再外发'
          });
        }
        scanTextExtras(filePath, fileName, text);
        if (ext === '.csv' || ext === '.tsv') {
          const formulaCount = countFormulaInjectionCells(text);
          if (formulaCount > 0) {
            pushFinding({
              filePath, fileName, severity: 'medium', code: 'csv-formula-injection',
              message: `检测到 ${formulaCount} 个以 =/+/-/@ 开头的单元格，存在表格公式注入风险`,
              count: formulaCount,
              fixHint: '文档工具 → 表格数据工坊 → 勾选防 CSV 公式注入'
            });
          }
        }
      }
    } catch (err) {
      pushFinding({
        filePath, fileName, severity: 'low', code: 'scan-error',
        message: err instanceof Error ? err.message : String(err),
        fixHint: '请检查文件权限或格式是否完整'
      });
    }
  }

  return {
    scannedAt: new Date().toISOString(),
    profile: profileId,
    totalFiles: (inputPaths || []).length,
    passedFiles: Math.max(0, (inputPaths || []).length - filesWithIssues.size),
    highCount: findings.filter(f => f.severity === 'high').length,
    mediumCount: findings.filter(f => f.severity === 'medium').length,
    lowCount: findings.filter(f => f.severity === 'low').length,
    findings
  };
}

/** 导出 Markdown 格式的外发体检报告 */
export function formatPreflightMarkdown(report: PreflightReport): string {
  const lines = [
    '# 外发前合规与质量体检报告',
    '',
    `- 扫描时间：${report.scannedAt}`,
    `- 扫描文件：${report.totalFiles} 个（通过 ${report.passedFiles} 个）`,
    `- 风险汇总：高风险 ${report.highCount} · 中风险 ${report.mediumCount} · 低风险 ${report.lowCount}`,
    ''
  ];
  if (report.findings.length === 0) {
    lines.push('全部文件通过离线合规体检，未发现风险项。');
    return lines.join('\n');
  }
  lines.push('| 级别 | 文件 | 问题说明 | 建议修复方式 |', '| --- | --- | --- | --- |');
  for (const f of report.findings) {
    const sev = f.severity === 'high' ? '高' : f.severity === 'medium' ? '中' : '低';
    lines.push(`| ${sev} | ${f.fileName} | ${f.message} | ${f.fixHint} |`);
  }
  return lines.join('\n');
}

/** 导出 JSON 格式的外发体检报告（适合 CI/CLI 门禁消费） */
export function formatPreflightJson(report: PreflightReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * 生成安全修复副本至独立输出目录（绝不覆盖源文件）：
 * - PDF：清空隐藏元数据并展平可编辑表单
 * - CSV/TSV：转义公式注入单元格
 * - JPEG/PNG：无损剥离 EXIF/元数据段
 */
export async function applyPreflightSafeFixes(
  inputPaths: string[],
  outputDir: string
): Promise<PreflightSafeFixResult> {
  const resolvedOut = path.resolve(outputDir);
  fs.mkdirSync(resolvedOut, { recursive: true });
  const fixedFiles: string[] = [];
  const skippedFiles: string[] = [];
  const actions: Array<{ fileName: string; action: string; outputPath: string }> = [];
  const errors: string[] = [];

  for (const raw of inputPaths || []) {
    const src = path.resolve(raw);
    const fileName = path.basename(src);
    if (!fs.existsSync(src)) {
      skippedFiles.push(src);
      continue;
    }
    if (path.resolve(path.dirname(src)) === resolvedOut) {
      errors.push(`${fileName}: 输出目录不能与源文件目录相同`);
      continue;
    }

    const ext = path.extname(src).toLowerCase();
    const outPath = path.join(resolvedOut, fileName);

    try {
      if (ext === '.pdf') {
        const { PDFDocument } = await import('pdf-lib');
        const bytes = fs.readFileSync(src);
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
        doc.setAuthor('');
        doc.setCreator('');
        doc.setProducer('');
        doc.setKeywords([]);
        doc.setSubject('');
        try {
          const form = doc.getForm();
          if (form.getFields().length > 0) form.flatten();
        } catch { /* no form or unsupported */ }
        fs.writeFileSync(outPath, await doc.save());
        fixedFiles.push(outPath);
        actions.push({ fileName, action: 'pdf-strip-meta-and-flatten', outputPath: outPath });
      } else if (ext === '.csv' || ext === '.tsv') {
        const delim = ext === '.tsv' ? '\t' : ',';
        const text = readTextWithEncoding(src);
        const fixedLines = text.split(/\r?\n/).map(line =>
          line.split(delim).map(rawCell => {
            const unquoted = rawCell.replace(/^"|"$/g, '');
            const safe = escapeFormulaCell(unquoted);
            return rawCell.startsWith('"') && rawCell.endsWith('"') ? `"${safe}"` : safe;
          }).join(delim)
        );
        fs.writeFileSync(outPath, fixedLines.join('\n'), 'utf-8');
        fixedFiles.push(outPath);
        actions.push({ fileName, action: 'csv-escape-formulas', outputPath: outPath });
      } else if (ext === '.jpg' || ext === '.jpeg') {
        const stripped = stripJpegApp1Segments(fs.readFileSync(src));
        fs.writeFileSync(outPath, stripped);
        fixedFiles.push(outPath);
        actions.push({ fileName, action: 'jpeg-strip-exif', outputPath: outPath });
      } else if (ext === '.png') {
        const stripped = stripPngMetadataChunks(fs.readFileSync(src));
        fs.writeFileSync(outPath, stripped);
        fixedFiles.push(outPath);
        actions.push({ fileName, action: 'png-strip-metadata', outputPath: outPath });
      } else if (detectOfficeMetaFormat(src)) {
        await stripOfficeMetadata(src, outPath);
        fixedFiles.push(outPath);
        actions.push({ fileName, action: 'office-strip-metadata', outputPath: outPath });
      } else {
        skippedFiles.push(src);
      }
    } catch (err) {
      errors.push(`${fileName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { outputDir: resolvedOut, fixedFiles, skippedFiles, actions, errors };
}

/** 导出 HTML 格式的外发体检报告 */
export function formatPreflightHtml(report: PreflightReport): string {
  const rows = report.findings
    .map(f => `<tr><td>${escapeHtml(f.severity.toUpperCase())}</td><td>${escapeHtml(f.fileName)}</td><td>${escapeHtml(f.message)}</td><td>${escapeHtml(f.fixHint)}</td></tr>`)
    .join('');
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>Pre-flight Audit Report</title>
  <style>body{font-family:sans-serif;padding:24px;color:#1e293b}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}th{background:#f1f5f9}</style>
  </head><body><h1>外发前合规与质量体检报告</h1>
  <p>扫描文件：${report.totalFiles} · 通过：${report.passedFiles} · 高：${report.highCount} · 中：${report.mediumCount} · 低：${report.lowCount}</p>
  <table><thead><tr><th>级别</th><th>文件</th><th>问题</th><th>建议修复</th></tr></thead><tbody>${rows || '<tr><td colspan="4">全部通过</td></tr>'}</tbody></table>
  </body></html>`;
}
