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

export type PreflightSeverity = 'high' | 'medium' | 'low';

export interface PreflightFinding {
  filePath: string;
  fileName: string;
  severity: PreflightSeverity;
  code:
    | 'sensitive-data'
    | 'pdf-unflattened-form'
    | 'pdf-metadata'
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
  totalFiles: number;
  passedFiles: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  findings: PreflightFinding[];
}

const TEXT_EXTS = new Set(['.txt', '.md', '.markdown', '.html', '.htm', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.srt', '.vtt']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const DEFAULT_RULES = { phone: true, 'id-card': true, email: true, 'bank-card': true, ip: false };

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

/** 批量执行离线外发前合规体检 */
export async function runPreflightAudit(inputPaths: string[]): Promise<PreflightReport> {
  const findings: PreflightFinding[] = [];
  const filesWithIssues = new Set<string>();

  const pushFinding = (f: PreflightFinding) => {
    findings.push(f);
    filesWithIssues.add(f.filePath);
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
      } else if (IMAGE_EXTS.has(ext)) {
        if (ext === '.jpg' || ext === '.jpeg') {
          const head = fs.readFileSync(filePath).subarray(0, 65536);
          if (hasJpegExifMarker(head)) {
            pushFinding({
              filePath, fileName, severity: 'medium', code: 'image-exif-risk',
              message: '检测到 EXIF/XMP 元数据段（可能包含拍摄设备或 GPS 位置）',
              fixHint: '文档工具 → 图片批处理（自动清除 EXIF/GPS）'
            });
          }
        }
      } else if (TEXT_EXTS.has(ext)) {
        const text = readTextWithEncoding(filePath).slice(0, 200_000);
        const matches = scanSensitiveText(text, DEFAULT_RULES);
        if (matches.length > 0) {
          pushFinding({
            filePath, fileName, severity: 'high', code: 'sensitive-data',
            message: `检测到 ${matches.length} 处疑似敏感隐私信息（手机号/身份证/邮箱/银行卡）`,
            count: matches.length,
            fixHint: '使用「隐私脱敏」生成脱敏副本后再外发'
          });
        }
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
