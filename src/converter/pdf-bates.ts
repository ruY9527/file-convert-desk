/**
 * v3.8 阶段 1：PDF 跨文档连续贝茨编号（Bates Numbering）。
 * 适用法务卷宗、合同归档、审计底稿：支持多文件连续递增编号、6 锚点位置、奇偶页镜像、跳过首页，
 * 自适应页面实际尺寸并输出每份文件起止编号索引 CSV。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { assertInsideDir, sanitizeFileName } from './mail-merge';
import { escapeFormulaCell } from './pdf-form';

export type BatesPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface BatesNumberingOptions {
  inputPaths: string[];
  outputDir: string;
  prefix?: string;
  suffix?: string;
  digits?: number;
  startNumber?: number;
  position?: BatesPosition;
  mirrorEvenPages?: boolean;
  skipFirstPage?: boolean;
  fontSize?: number;
  opacity?: number;
  colorHex?: string;
  marginPt?: number;
  exportIndexCsv?: boolean;
}

export interface BatesFileRange {
  inputPath: string;
  outputPath: string;
  pageCount: number;
  numberedPages: number;
  firstBates: string;
  lastBates: string;
}

export interface BatesNumberingResult {
  outputDir: string;
  files: BatesFileRange[];
  nextNumber: number;
  totalNumberedPages: number;
  indexCsvPath?: string;
}

let pdfLibPromise: Promise<typeof import('pdf-lib')> | null = null;
async function getPdfLib(): Promise<typeof import('pdf-lib')> {
  if (!pdfLibPromise) pdfLibPromise = import('pdf-lib');
  return pdfLibPromise;
}

/** 格式化单条贝茨编号 */
export function formatBatesNumber(
  num: number,
  options: { prefix?: string; suffix?: string; digits?: number } = {}
): string {
  const digits = Math.max(1, Math.min(12, Math.floor(options.digits ?? 6)));
  const prefix = options.prefix ?? '';
  const suffix = options.suffix ?? '';
  return `${prefix}${String(Math.max(0, Math.floor(num))).padStart(digits, '0')}${suffix}`;
}

function parseHexColor(hex?: string): { r: number; g: number; b: number } {
  const clean = (hex || '#1e293b').replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 0.12, g: 0.16, b: 0.23 };
  return {
    r: parseInt(clean.slice(0, 2), 16) / 255,
    g: parseInt(clean.slice(2, 4), 16) / 255,
    b: parseInt(clean.slice(4, 6), 16) / 255
  };
}

function resolveAnchorPosition(position: BatesPosition, pageIndex1Based: number, mirrorEvenPages: boolean): BatesPosition {
  if (!mirrorEvenPages || pageIndex1Based % 2 === 1) return position;
  if (position === 'top-left') return 'top-right';
  if (position === 'top-right') return 'top-left';
  if (position === 'bottom-left') return 'bottom-right';
  if (position === 'bottom-right') return 'bottom-left';
  return position;
}

/** 对多份 PDF 执行跨文档连续贝茨编号并可选输出索引 CSV */
export async function applyBatesNumbering(options: BatesNumberingOptions): Promise<BatesNumberingResult> {
  if (!Array.isArray(options.inputPaths) || options.inputPaths.length === 0) {
    throw new UserFacingError('请至少选择一个 PDF 文件');
  }
  if (!options.outputDir || !options.outputDir.trim()) {
    throw new UserFacingError('请指定输出目录');
  }

  const outputDir = path.resolve(options.outputDir.trim());
  fs.mkdirSync(outputDir, { recursive: true });

  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  const digits = Math.max(1, Math.min(12, Math.floor(options.digits ?? 6)));
  const prefix = options.prefix ?? '';
  const suffix = options.suffix ?? '';
  let current = Math.max(0, Math.floor(options.startNumber ?? 1));
  const position: BatesPosition = options.position || 'bottom-right';
  const mirrorEvenPages = Boolean(options.mirrorEvenPages);
  const skipFirstPage = Boolean(options.skipFirstPage);
  const fontSize = Math.max(6, Math.min(36, options.fontSize ?? 10));
  const opacity = Math.max(0.1, Math.min(1, options.opacity ?? 0.9));
  const marginPt = Math.max(8, Math.min(72, options.marginPt ?? 24));
  const { r, g, b } = parseHexColor(options.colorHex);

  const files: BatesFileRange[] = [];
  const usedNames = new Set<string>();
  let totalNumberedPages = 0;

  for (const rawPath of options.inputPaths) {
    const inputPath = path.resolve(rawPath);
    if (!fs.existsSync(inputPath)) throw new UserFacingError(`找不到 PDF 文件：${inputPath}`);

    const doc = await PDFDocument.load(fs.readFileSync(inputPath), { ignoreEncryption: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const pageCount = doc.getPageCount();
    let firstBates = '';
    let lastBates = '';
    let numberedPages = 0;

    for (let i = 0; i < pageCount; i += 1) {
      if (skipFirstPage && i === 0) continue;
      const page = doc.getPage(i);
      const { width, height } = page.getSize();
      const label = formatBatesNumber(current, { prefix, suffix, digits });
      const textWidth = font.widthOfTextAtSize(label, fontSize);
      const anchor = resolveAnchorPosition(position, i + 1, mirrorEvenPages);

      let x = marginPt;
      if (anchor.endsWith('center')) x = (width - textWidth) / 2;
      else if (anchor.endsWith('right')) x = width - marginPt - textWidth;

      const y = anchor.startsWith('top') ? height - marginPt - fontSize : marginPt;

      page.drawText(label, {
        x: Math.max(4, x),
        y: Math.max(4, y),
        size: fontSize,
        font,
        color: rgb(r, g, b),
        opacity
      });

      if (!firstBates) firstBates = label;
      lastBates = label;
      current += 1;
      numberedPages += 1;
      totalNumberedPages += 1;
    }

    const rawBase = sanitizeFileName(path.basename(inputPath, path.extname(inputPath))) || 'document';
    let filename = `${rawBase}-bates.pdf`;
    let seq = 2;
    while (usedNames.has(filename.toLowerCase())) {
      filename = `${rawBase}-bates_${seq}.pdf`;
      seq += 1;
    }
    usedNames.add(filename.toLowerCase());
    const outputPath = path.join(outputDir, filename);
    assertInsideDir(outputDir, outputPath);
    fs.writeFileSync(outputPath, await doc.save());

    files.push({ inputPath, outputPath, pageCount, numberedPages, firstBates, lastBates });
  }

  let indexCsvPath: string | undefined;
  if (options.exportIndexCsv !== false && files.length > 0) {
    const csvLines = [
      'source_file,output_file,page_count,numbered_pages,first_bates,last_bates',
      ...files.map(f => [
        path.basename(f.inputPath),
        path.basename(f.outputPath),
        String(f.pageCount),
        String(f.numberedPages),
        f.firstBates,
        f.lastBates
      ].map(v => {
        const safe = escapeFormulaCell(v);
        return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
      }).join(','))
    ];
    indexCsvPath = path.join(outputDir, 'bates-index.csv');
    assertInsideDir(outputDir, indexCsvPath);
    fs.writeFileSync(indexCsvPath, `\uFEFF${csvLines.join('\r\n')}`, 'utf-8');
  }

  return { outputDir, files, nextNumber: current, totalNumberedPages, indexCsvPath };
}
