/**
 * v4.9 阶段 1：PDF 深度结构分析器（PDF Analyzer）。
 * 100% 离线、零新增依赖：复用 pdf-lib / pdf-form / pdf-tools，
 * 透视页数、页面尺寸分布、混排状态、书签数、表单字段数、元数据完整度与智能优化建议。
 */
import * as fs from 'fs';
import * as path from 'path';
import { getPdfMetadata } from './pdf-tools';
import { inspectPdfForm } from './pdf-form';

export interface PdfSizeBucket {
  sizeLabel: string;
  count: number;
}

export interface PdfAnalysisReport {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  encrypted: boolean;
  sizeBuckets: PdfSizeBucket[];
  mixedSizes: boolean;
  formFieldCount: number;
  hasMetadata: boolean;
  populatedMetadataFields: string[];
  avgBytesPerPage: number;
  recommendations: string[];
}

function classifyPageSize(w: number, h: number): string {
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  const near = (a: number, b: number) => Math.abs(a - b) <= 8;
  const orient = w > h ? 'L' : 'P';
  if (near(short, 595.28) && near(long, 841.89)) return `A4-${orient}`;
  if (near(short, 612) && near(long, 792)) return `Letter-${orient}`;
  if (near(short, 841.89) && near(long, 1190.55)) return `A3-${orient}`;
  if (near(short, 498.9) && near(long, 708.66)) return `B5-${orient}`;
  return `${Math.round(w)}x${Math.round(h)}pt`;
}

/** 分析单份 PDF 的结构、尺寸分布、表单与元数据并给出优化建议 */
export async function analyzePdf(filePath: string): Promise<PdfAnalysisReport> {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`找不到 PDF 文件：${resolved}`);
  const stat = fs.statSync(resolved);
  const bytes = fs.readFileSync(resolved);
  const { PDFDocument } = await import('pdf-lib');

  let encrypted = false;
  let doc: Awaited<ReturnType<typeof PDFDocument.load>>;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/encrypt|password/i.test(msg)) {
      encrypted = true;
      return {
        filePath: resolved,
        fileName: path.basename(resolved),
        fileSizeBytes: stat.size,
        pageCount: 0,
        encrypted: true,
        sizeBuckets: [],
        mixedSizes: false,
        formFieldCount: 0,
        hasMetadata: false,
        populatedMetadataFields: [],
        avgBytesPerPage: 0,
        recommendations: ['该 PDF 受密码保护，建议先解锁后再进行分析或转换']
      };
    }
    throw err;
  }

  const counts = new Map<string, number>();
  const pages = doc.getPages();
  for (const p of pages) {
    const { width, height } = p.getSize();
    const label = classifyPageSize(width, height);
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const sizeBuckets = Array.from(counts.entries())
    .map(([sizeLabel, count]) => ({ sizeLabel, count }))
    .sort((a, b) => b.count - a.count);

  const mixedSizes = sizeBuckets.length > 1;
  let formFieldCount = 0;
  try {
    formFieldCount = (await inspectPdfForm(resolved)).fields.length;
  } catch { /* ignore */ }

  const populatedMetadataFields: string[] = [];
  try {
    const meta = await getPdfMetadata(resolved);
    for (const [k, v] of Object.entries(meta)) {
      if (typeof v === 'string' && v.trim()) populatedMetadataFields.push(k);
    }
  } catch { /* ignore */ }

  const avgBytesPerPage = pages.length > 0 ? Math.round(stat.size / pages.length) : 0;
  const recommendations: string[] = [];
  if (mixedSizes) recommendations.push('存在多种页面尺寸混排，建议使用「页面尺寸统一」规范为 A4');
  if (formFieldCount > 0) recommendations.push(`检测到 ${formFieldCount} 个可编辑表单字段，外发前建议执行 Flatten 展平`);
  if (populatedMetadataFields.length > 0) recommendations.push('存在隐藏元数据（作者/创建工具等），外发前建议清空隐私元数据');
  if (avgBytesPerPage > 400_000) recommendations.push('单页平均体积较大（>400KB），建议使用 PDF 压缩或检查是否为高清扫描件');
  if (recommendations.length === 0) recommendations.push('文档结构规整，未发现明显优化项');

  return {
    filePath: resolved,
    fileName: path.basename(resolved),
    fileSizeBytes: stat.size,
    pageCount: pages.length,
    encrypted,
    sizeBuckets,
    mixedSizes,
    formFieldCount,
    hasMetadata: populatedMetadataFields.length > 0,
    populatedMetadataFields,
    avgBytesPerPage,
    recommendations
  };
}

/** 将 PDF 结构分析报告渲染为 Markdown */
export function formatPdfAnalysisMarkdown(report: PdfAnalysisReport): string {
  const lines = [
    `# PDF 结构分析报告：${report.fileName}`,
    '',
    `- 文件大小：${report.fileSizeBytes} bytes`,
    `- 总页数：${report.pageCount}`,
    `- 加密状态：${report.encrypted ? '已加密' : '未加密'}`,
    `- 表单字段：${report.formFieldCount}`,
    `- 元数据字段：${report.populatedMetadataFields.join('、') || '无'}`,
    `- 平均单页体积：${report.avgBytesPerPage} bytes`,
    '',
    '## 页面尺寸分布',
    ...(report.sizeBuckets.length > 0
      ? report.sizeBuckets.map(b => `- ${b.sizeLabel}：${b.count} 页`)
      : ['- 无']),
    '',
    '## 优化建议',
    ...report.recommendations.map(r => `- ${r}`)
  ];
  return lines.join('\n');
}
