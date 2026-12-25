/**
 * v3.6 阶段 1：PDF 表单（AcroForm）离线读取、填写、Flatten 展平、数据表批量填表与批量汇总导出。
 * 零新增依赖：完全基于 pdf-lib / xlsx / jszip，复用 mail-merge 的安全文件名与路径校验。
 */
import * as fs from 'fs';
import * as path from 'path';
import { UserFacingError } from './errors';
import { assertInsideDir, loadMailMergeData, renderMailMergeText, sanitizeFileName } from './mail-merge';

export type PdfFormFieldKind = 'text' | 'checkbox' | 'dropdown' | 'radio' | 'option-list' | 'unknown';

export interface PdfFormFieldInfo {
  name: string;
  kind: PdfFormFieldKind;
  value: string | boolean | string[];
  options?: string[];
  readOnly: boolean;
}

export interface PdfFormInspectResult {
  filePath: string;
  hasXfa: boolean;
  fields: PdfFormFieldInfo[];
}

export interface PdfFormFillResult {
  outputPath: string;
  filledCount: number;
  skippedFields: string[];
  flattened: boolean;
}

export interface PdfFormBatchFillOptions {
  templatePath: string;
  dataPath: string;
  sheetName?: string;
  rowRange?: string;
  outputDir: string;
  nameTemplate?: string;
  flatten?: boolean;
  packAsZip?: boolean;
  maxRows?: number;
  onProgress?: (info: { current: number; total: number; percent: number }) => void;
  isCancelled?: () => boolean;
}

export interface PdfFormBatchFillResult {
  outputDir: string;
  outputs: string[];
  zipPath?: string;
  generated: number;
  totalRows: number;
  truncated: boolean;
  cancelled: boolean;
  matchedFields: string[];
  missingFields: string[];
}

export type PdfFormExtractFormat = 'csv' | 'xlsx' | 'json';

export interface PdfFormExtractOptions {
  inputPaths: string[];
  outputPath: string;
  format: PdfFormExtractFormat;
  escapeFormulaInjection?: boolean;
}

export interface PdfFormExtractResult {
  outputPath: string;
  format: PdfFormExtractFormat;
  fileCount: number;
  columns: string[];
  rows: Record<string, string>[];
  warnings: string[];
}

export const DEFAULT_MAX_FORM_BATCH_ROWS = 1000;
const TRUTHY_CHECKBOX = new Set(['true', '1', 'yes', 'y', 'on', 'checked', '是', '√', '✓']);

let pdfLibPromise: Promise<typeof import('pdf-lib')> | null = null;
async function getPdfLib(): Promise<typeof import('pdf-lib')> {
  if (!pdfLibPromise) pdfLibPromise = import('pdf-lib');
  return pdfLibPromise;
}

function parseCheckboxValue(raw: string | boolean | string[]): boolean {
  if (typeof raw === 'boolean') return raw;
  if (Array.isArray(raw)) return raw.length > 0 && parseCheckboxValue(raw[0]);
  return TRUTHY_CHECKBOX.has(String(raw).trim().toLowerCase());
}

/** 防止 CSV 公式注入（可选）：对以 = + - @ 开头的单元格前置单引号 */
export function escapeFormulaCell(value: string): string {
  if (/^[=+\-@\t\r]/.test(value)) return `'${value}`;
  return value;
}

function csvCell(value: string, escapeFormula: boolean): string {
  const safe = escapeFormula ? escapeFormulaCell(value) : value;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

async function loadPdfDoc(filePath: string) {
  const target = (filePath || '').trim();
  if (!target || !fs.existsSync(target)) {
    throw new UserFacingError(`找不到 PDF 文件：${target || '(空)'}`);
  }
  const { PDFDocument } = await getPdfLib();
  try {
    return await PDFDocument.load(fs.readFileSync(target), { ignoreEncryption: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/encrypt|password/i.test(msg)) {
      throw new UserFacingError('该 PDF 受密码保护，请先解锁后再操作表单');
    }
    throw new UserFacingError('无法读取 PDF 文件，可能不是有效的 PDF 或已损坏');
  }
}

/** 读取 PDF 中的 AcroForm 字段列表与当前值，并检测是否为 XFA 动态表单 */
export async function inspectPdfForm(inputPath: string): Promise<PdfFormInspectResult> {
  const pdfLib = await getPdfLib();
  const doc = await loadPdfDoc(inputPath);
  const form = doc.getForm();
  const hasXfa = typeof form.hasXFA === 'function' ? form.hasXFA() : false;
  const fields: PdfFormFieldInfo[] = [];

  for (const field of form.getFields()) {
    const name = field.getName();
    const readOnly = typeof field.isReadOnly === 'function' ? field.isReadOnly() : false;

    if (field instanceof pdfLib.PDFTextField) {
      fields.push({ name, kind: 'text', value: field.getText() ?? '', readOnly });
    } else if (field instanceof pdfLib.PDFCheckBox) {
      fields.push({ name, kind: 'checkbox', value: field.isChecked(), readOnly });
    } else if (field instanceof pdfLib.PDFDropdown) {
      const selected = field.getSelected();
      fields.push({
        name,
        kind: 'dropdown',
        value: selected.length <= 1 ? (selected[0] ?? '') : selected,
        options: field.getOptions(),
        readOnly
      });
    } else if (field instanceof pdfLib.PDFRadioGroup) {
      fields.push({
        name,
        kind: 'radio',
        value: field.getSelected() ?? '',
        options: field.getOptions(),
        readOnly
      });
    } else if (field instanceof pdfLib.PDFOptionList) {
      fields.push({
        name,
        kind: 'option-list',
        value: field.getSelected(),
        options: field.getOptions(),
        readOnly
      });
    } else {
      fields.push({ name, kind: 'unknown', value: '', readOnly });
    }
  }

  return { filePath: path.resolve(inputPath), hasXfa, fields };
}

/** 填写单份 PDF 表单并可选 Flatten 展平防篡改 */
export async function fillPdfForm(
  inputPath: string,
  outputPath: string,
  values: Record<string, string | boolean | string[]>,
  options: { flatten?: boolean } = {}
): Promise<PdfFormFillResult> {
  const out = (outputPath || '').trim();
  if (!out) throw new UserFacingError('请指定输出 PDF 路径');

  const pdfLib = await getPdfLib();
  const doc = await loadPdfDoc(inputPath);
  const form = doc.getForm();
  const hasXfa = typeof form.hasXFA === 'function' ? form.hasXFA() : false;
  const allFields = form.getFields();

  if (hasXfa && allFields.length === 0) {
    throw new UserFacingError('该 PDF 使用 Adobe XFA 动态表单格式，暂不支持离线编辑（仅支持标准 AcroForm）');
  }
  if (allFields.length === 0) {
    throw new UserFacingError('该 PDF 不包含可填写的 AcroForm 表单字段');
  }

  const fieldMap = new Map(allFields.map(f => [f.getName(), f]));
  let filledCount = 0;
  const skippedFields: string[] = [];

  for (const [key, rawValue] of Object.entries(values || {})) {
    const field = fieldMap.get(key);
    if (!field) {
      skippedFields.push(key);
      continue;
    }
    try {
      if (field instanceof pdfLib.PDFTextField) {
        const text = Array.isArray(rawValue) ? rawValue.join(', ') : String(rawValue ?? '');
        field.setText(text);
        filledCount += 1;
      } else if (field instanceof pdfLib.PDFCheckBox) {
        if (parseCheckboxValue(rawValue)) field.check();
        else field.uncheck();
        filledCount += 1;
      } else if (field instanceof pdfLib.PDFDropdown) {
        const val = Array.isArray(rawValue) ? rawValue[0] : String(rawValue ?? '');
        if (val) {
          field.select(val);
          filledCount += 1;
        }
      } else if (field instanceof pdfLib.PDFRadioGroup) {
        const val = Array.isArray(rawValue) ? rawValue[0] : String(rawValue ?? '');
        if (val) {
          field.select(val);
          filledCount += 1;
        }
      } else if (field instanceof pdfLib.PDFOptionList) {
        const list = Array.isArray(rawValue) ? rawValue.map(String) : [String(rawValue ?? '')].filter(Boolean);
        if (list.length > 0) {
          field.select(list);
          filledCount += 1;
        }
      } else {
        skippedFields.push(key);
      }
    } catch {
      skippedFields.push(key);
    }
  }

  let flattened = false;
  if (options.flatten) {
    form.flatten();
    flattened = true;
  }

  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, await doc.save());
  return { outputPath: path.resolve(out), filledCount, skippedFields, flattened };
}

function allocateSafePdfPath(outputDir: string, baseName: string, used: Set<string>): string {
  const safeBase = sanitizeFileName(baseName) || 'form';
  let candidate = `${safeBase}.pdf`;
  let seq = 2;
  while (used.has(candidate.toLowerCase()) || fs.existsSync(path.join(outputDir, candidate))) {
    candidate = `${safeBase}_${seq}.pdf`;
    seq += 1;
  }
  used.add(candidate.toLowerCase());
  const full = path.join(outputDir, candidate);
  assertInsideDir(outputDir, full);
  return full;
}

/** 使用 XLSX / CSV / JSON 数据表批量填充同一份 PDF 表单模板 */
export async function batchFillPdfForm(options: PdfFormBatchFillOptions): Promise<PdfFormBatchFillResult> {
  const outputDir = path.resolve((options.outputDir || '').trim());
  if (!options.outputDir || !options.outputDir.trim()) {
    throw new UserFacingError('请指定输出目录');
  }
  const inspected = await inspectPdfForm(options.templatePath);
  if (inspected.hasXfa && inspected.fields.length === 0) {
    throw new UserFacingError('该 PDF 使用 Adobe XFA 动态表单格式，暂不支持离线批量填表');
  }
  if (inspected.fields.length === 0) {
    throw new UserFacingError('模板 PDF 不包含任何 AcroForm 表单字段');
  }

  const table = await loadMailMergeData(options.dataPath, {
    sheetName: options.sheetName,
    rowRange: options.rowRange
  });
  if (table.rows.length === 0) {
    throw new UserFacingError('数据表中没有可填充的数据行');
  }

  const maxRows = Math.max(1, Math.min(options.maxRows || DEFAULT_MAX_FORM_BATCH_ROWS, 5000));
  const truncated = table.rows.length > maxRows;
  const rowsToRun = truncated ? table.rows.slice(0, maxRows) : table.rows;

  const fieldNames = inspected.fields.map(f => f.name);
  const colSet = new Set(table.columns);
  const matchedFields = fieldNames.filter(name => colSet.has(name));
  const missingFields = fieldNames.filter(name => !colSet.has(name));

  fs.mkdirSync(outputDir, { recursive: true });
  const outputs: string[] = [];
  const usedNames = new Set<string>();
  const nameTemplate = (options.nameTemplate || '').trim() || 'form-{{index}}';
  let cancelled = false;

  for (let i = 0; i < rowsToRun.length; i += 1) {
    if (options.isCancelled?.()) {
      cancelled = true;
      break;
    }
    const row = rowsToRun[i];
    const rowContext: Record<string, string> = { ...row, index: String(i + 1) };
    const renderedBase = renderMailMergeText(nameTemplate, rowContext, { escape: 'none' });
    const outPath = allocateSafePdfPath(outputDir, renderedBase, usedNames);

    await fillPdfForm(options.templatePath, outPath, row, { flatten: options.flatten });
    outputs.push(outPath);

    const current = i + 1;
    options.onProgress?.({
      current,
      total: rowsToRun.length,
      percent: Math.round((current / rowsToRun.length) * 100)
    });
  }

  let zipPath: string | undefined;
  if (options.packAsZip && outputs.length > 0) {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    for (const file of outputs) {
      zip.file(path.basename(file), fs.readFileSync(file));
    }
    const zipName = `${sanitizeFileName(path.basename(options.templatePath, '.pdf')) || 'forms'}-batch.zip`;
    zipPath = path.join(outputDir, zipName);
    assertInsideDir(outputDir, zipPath);
    fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));
  }

  return {
    outputDir,
    outputs,
    zipPath,
    generated: outputs.length,
    totalRows: table.rows.length,
    truncated,
    cancelled,
    matchedFields,
    missingFields
  };
}

/** 批量提取多份已填写 PDF 表单的字段并汇总导出为 CSV / XLSX / JSON */
export async function extractPdfFormsToTable(options: PdfFormExtractOptions): Promise<PdfFormExtractResult> {
  if (!Array.isArray(options.inputPaths) || options.inputPaths.length === 0) {
    throw new UserFacingError('请至少选择一个 PDF 表单文件');
  }
  const outputPath = path.resolve((options.outputPath || '').trim());
  if (!options.outputPath || !options.outputPath.trim()) {
    throw new UserFacingError('请指定汇总输出文件路径');
  }

  const columns: string[] = ['_source_file'];
  const colSet = new Set<string>(columns);
  const rows: Record<string, string>[] = [];
  const warnings: string[] = [];

  for (const file of options.inputPaths) {
    try {
      const inspected = await inspectPdfForm(file);
      if (inspected.hasXfa && inspected.fields.length === 0) {
        warnings.push(`${path.basename(file)}：为 XFA 动态表单，已跳过`);
        continue;
      }
      const row: Record<string, string> = { _source_file: path.basename(file) };
      for (const field of inspected.fields) {
        if (!colSet.has(field.name)) {
          colSet.add(field.name);
          columns.push(field.name);
        }
        row[field.name] = Array.isArray(field.value)
          ? field.value.join('; ')
          : (typeof field.value === 'boolean' ? (field.value ? 'true' : 'false') : String(field.value ?? ''));
      }
      rows.push(row);
    } catch (err) {
      warnings.push(`${path.basename(file)}：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 补齐缺省列
  const normalizedRows = rows.map(r => {
    const out: Record<string, string> = {};
    for (const col of columns) out[col] = r[col] ?? '';
    return out;
  });

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const escapeFormula = options.escapeFormulaInjection === true;

  if (options.format === 'json') {
    fs.writeFileSync(outputPath, JSON.stringify(normalizedRows, null, 2), 'utf-8');
  } else if (options.format === 'csv') {
    const lines = [
      columns.map(c => csvCell(c, escapeFormula)).join(','),
      ...normalizedRows.map(r => columns.map(c => csvCell(r[c], escapeFormula)).join(','))
    ];
    fs.writeFileSync(outputPath, `\uFEFF${lines.join('\r\n')}`, 'utf-8');
  } else {
    const XLSX = await import('xlsx');
    const aoa: string[][] = [
      columns,
      ...normalizedRows.map(r => columns.map(c => (escapeFormula ? escapeFormulaCell(r[c]) : r[c])))
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'FormData');
    fs.writeFileSync(outputPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  }

  return {
    outputPath,
    format: options.format,
    fileCount: rows.length,
    columns,
    rows: normalizedRows,
    warnings
  };
}
