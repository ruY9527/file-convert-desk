/**
 * v5.3 阶段 1：PDF 相关 CLI 子命令处理器（pdf / pdf-analyze / pdf-side-by-side）。
 */
import { addWatermark, mergePdfs, splitPdf } from '../../converter/pdf-tools';
import { normalizePdfPages, STANDARD_PAGE_SIZES, StandardPageSize, PdfCropOptions } from '../../converter/pdf-page-box';
import { extractPdfFormsToTable, inspectPdfForm, PdfFormExtractFormat } from '../../converter/pdf-form';
import { comparePdfsVisually } from '../../converter/pdf-visual-diff';
import { extractPdfAnnotations } from '../../converter/pdf-annotations';
import { applyBatesNumbering } from '../../converter/pdf-bates';
import { analyzePdf, formatPdfAnalysisMarkdown } from '../../converter/pdf-analyzer';
import { mergePdfsSideBySide } from '../../converter/pdf-side-by-side';
import { applyPdfSeamStamp } from '../../converter/pdf-seam-stamp';
import { compressPdf } from '../../converter/pdf-compressor';
import { PdfWatermarkOptions } from '../../types';
import { CliContext, CliRunResult } from '../types';

export async function handlePdfCommand(command: string, ctx: CliContext): Promise<CliRunResult | null> {
  const { values, positionals, fail, emit } = ctx;

  if (command === 'pdf-analyze') {
    const filePath = positionals[0];
    if (!filePath) return fail('用法：fcd pdf-analyze <file.pdf> [--json]');
    const report = await analyzePdf(filePath);
    return emit(report, formatPdfAnalysisMarkdown(report));
  }

  if (command === 'pdf-side-by-side') {
    const [leftPath, rightPath] = positionals;
    if (!leftPath || !rightPath || !values.output) {
      return fail('用法：fcd pdf-side-by-side <left.pdf> <right.pdf> -o <out.pdf> [--json]');
    }
    const res = await mergePdfsSideBySide({ leftPath, rightPath, outputPath: values.output });
    return emit(res, `已合成并排对照 PDF：${res.outputPath}（${res.outputPages} 页）`);
  }

  if (command !== 'pdf') return null;

  const action = positionals[0];
  if (action === 'merge') {
    const inputs = positionals.slice(1);
    const output = values.output;
    if (inputs.length < 2 || !output) return fail('用法：fcd pdf merge <a.pdf> <b.pdf> ... -o <output.pdf>');
    const autoBookmarks = values['auto-bookmarks'] === true;
    const result = await mergePdfs(inputs, output, autoBookmarks ? { autoBookmarks: true } : undefined);
    return emit({ outputPath: result, count: inputs.length, autoBookmarks }, result);
  }
  if (action === 'split') {
    const input = positionals[1];
    const pageRanges = values['page-ranges'];
    const output = values.output;
    if (!input || !pageRanges || !output) return fail('用法：fcd pdf split <input.pdf> --page-ranges <1-3,5> -o <outputDir>');
    const mode = values.mode === 'split-multiple' ? 'split-multiple' : 'extract-single';
    const outputs = await splitPdf(input, pageRanges, output, mode);
    return emit({ outputs }, outputs.join('\n'));
  }
  if (action === 'compress') {
    const input = positionals[1];
    const output = values.output;
    if (!input || !output) return fail('用法：fcd pdf compress <input.pdf> -o <output.pdf> [--preset light|balanced|extreme]');
    const preset = values.preset === 'light' || values.preset === 'extreme' ? values.preset : 'balanced';
    const result = await compressPdf({ inputPath: input, outputPath: output, preset });
    return emit(result, `${result.outputPath} (${result.originalSize} → ${result.compressedSize} bytes)`);
  }
  if (action === 'watermark') {
    const input = positionals[1];
    const output = values.output;
    const text = values.text;
    if (!input || !output || !text) return fail('用法：fcd pdf watermark <input.pdf> -o <output.pdf> --text <水印文字>');
    const watermark: PdfWatermarkOptions = {
      text,
      fontSize: Math.max(8, Math.min(120, Number(values['font-size']) || 36)),
      opacity: Math.max(0.05, Math.min(1, Number(values.opacity) || 0.25)),
      color: values.color || '#808080',
      rotate: Number(values.rotation) || -45
    };
    const result = await addWatermark(input, output, watermark);
    return emit({ outputPath: result }, result);
  }
  if (action === 'normalize') {
    const input = positionals[1];
    const output = values.output;
    if (!input || !output) {
      return fail('用法：fcd pdf normalize <input.pdf> -o <output.pdf> [--size A4] [--crop 10,10,10,10]');
    }
    const rawSize = typeof values.size === 'string' ? values.size.trim() : '';
    if (rawSize && !(rawSize in STANDARD_PAGE_SIZES)) {
      return fail(`不支持的纸张尺寸：${rawSize}（可选 ${Object.keys(STANDARD_PAGE_SIZES).join('/')}）`);
    }
    let crop: PdfCropOptions | undefined;
    if (typeof values.crop === 'string' && values.crop.trim()) {
      const parts = values.crop.split(',').map(part => Number(part.trim()));
      if (parts.length !== 4 || parts.some(num => !Number.isFinite(num) || num < 0)) {
        return fail('--crop 格式应为上,右,下,左 四个非负数字（毫米），如 10,10,10,10');
      }
      crop = { unit: 'mm', top: parts[0], right: parts[1], bottom: parts[2], left: parts[3], applyTo: 'all' };
    }
    const targetSize = (rawSize || (!crop ? 'A4' : undefined)) as StandardPageSize | undefined;
    const result = await normalizePdfPages(input, output, {
      targetSize,
      autoOrientation: values['auto-orientation'] === true,
      crop
    });
    return emit({ outputPath: result, targetSize: targetSize || null, crop: crop || null }, result);
  }
  if (action === 'form') {
    const formAction = positionals[1];
    if (formAction === 'inspect') {
      const input = positionals[2];
      if (!input) return fail('用法：fcd pdf form inspect <file.pdf> [--json]');
      const result = await inspectPdfForm(input);
      return emit(result, result.fields.map(f => `${f.name}\t${f.kind}\t${String(f.value)}`).join('\n') || '（无 AcroForm 字段）');
    }
    if (formAction === 'extract') {
      const inputs = positionals.slice(2);
      const output = values.output;
      const fmt = (values.target || 'xlsx').toLowerCase() as PdfFormExtractFormat;
      if (inputs.length === 0 || !output || !['csv', 'xlsx', 'json'].includes(fmt)) {
        return fail('用法：fcd pdf form extract <files...> -o <out> [-t csv|xlsx|json] [--escape-formula] [--json]');
      }
      const result = await extractPdfFormsToTable({
        inputPaths: inputs,
        outputPath: output,
        format: fmt,
        escapeFormulaInjection: values['escape-formula'] === true
      });
      return emit(result, `已汇总 ${result.fileCount} 份表单 → ${result.outputPath}`);
    }
    return fail('未知子命令，可用：fcd pdf form inspect|extract');
  }
  if (action === 'visual-diff') {
    const [left, right] = [positionals[1], positionals[2]];
    if (!left || !right) {
      return fail('用法：fcd pdf visual-diff <left.pdf> <right.pdf> [-o report.pdf] [--tolerance 24] [--json]');
    }
    const tol = Number(values.tolerance);
    const result = await comparePdfsVisually({
      leftPath: left,
      rightPath: right,
      pageRanges: values['page-ranges'],
      tolerance: Number.isFinite(tol) ? tol : undefined,
      outputPdfPath: values.output,
      onlyChangedPages: true
    });
    return emit(result, `共对比 ${result.comparedPages} 页，${result.changedPageCount} 页存在视觉差异`);
  }
  if (action === 'annotations') {
    const input = positionals[1];
    if (!input) return fail('用法：fcd pdf annotations <file.pdf> [-o notes.md] [-t md|csv|json] [--json]');
    const rawFmt = (values.target || (values.output?.toLowerCase().endsWith('.csv') ? 'csv' : values.output?.toLowerCase().endsWith('.json') ? 'json' : 'md')).toLowerCase();
    const fmt = ['md', 'csv', 'json'].includes(rawFmt) ? (rawFmt as 'md' | 'csv' | 'json') : 'md';
    const result = await extractPdfAnnotations({
      inputPath: input,
      pageRanges: values['page-ranges'],
      outputPath: values.output,
      format: fmt
    });
    return emit(result, `已提取 ${result.annotations.length} 条批注/链接（共 ${result.totalPages} 页）`);
  }
  if (action === 'bates') {
    const inputs = positionals.slice(1);
    const output = values.output;
    if (inputs.length === 0 || !output) {
      return fail('用法：fcd pdf bates <files...> -o <dir> [--prefix DOC-] [--digits 6] [--start-number 1] [--json]');
    }
    const digits = Number(values.digits);
    const startNumber = Number(values['start-number']);
    const result = await applyBatesNumbering({
      inputPaths: inputs,
      outputDir: output,
      prefix: typeof values.prefix === 'string' ? values.prefix : undefined,
      digits: Number.isFinite(digits) ? digits : undefined,
      startNumber: Number.isFinite(startNumber) ? startNumber : undefined
    });
    return emit(result, `已编号 ${result.files.length} 份文件（共 ${result.totalNumberedPages} 页）→ ${result.outputDir}`);
  }
  if (action === 'seam-stamp') {
    const input = positionals[1];
    const stamp = typeof values.stamp === 'string' ? values.stamp : '';
    const output = values.output;
    if (!input || !stamp || !output) {
      return fail('用法：fcd pdf seam-stamp <input.pdf> --stamp <stamp.png|jpg> -o <out.pdf> [--edge right|left] [--skip-first] [--skip-last] [--height 110] [--opacity 0.85] [--json]');
    }
    const heightNum = Number(values.height);
    const opacityNum = Number(values.opacity);
    const res = await applyPdfSeamStamp({
      inputPath: input,
      stampImagePath: stamp,
      outputPath: output,
      edge: values.edge === 'left' ? 'left' : 'right',
      skipFirstPage: values['skip-first'] === true,
      skipLastPage: values['skip-last'] === true,
      stampHeightPt: Number.isFinite(heightNum) && heightNum > 0 ? heightNum : undefined,
      opacity: Number.isFinite(opacityNum) && opacityNum > 0 ? opacityNum : undefined
    });
    return emit(res, `已加盖骑缝章（${res.stampedPages}/${res.totalPages} 页）→ ${res.outputPath}`);
  }

  return fail('未知子命令，可用：fcd pdf merge|split|compress|watermark|normalize|form|visual-diff|annotations|bates|seam-stamp');
}
