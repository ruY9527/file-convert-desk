#!/usr/bin/env node
import * as os from 'os';
import * as path from 'path';
import { parseArgs } from 'util';
import { FileConverter, SUPPORTED_EXTENSIONS, detectFormat } from '../converter';
import { createAdapterRegistry, getCapabilityTable, getOutputFormats } from '../converter/adapters';
import { analyzeDocuments } from '../converter/doc-stats';
import { diffDocuments } from '../converter/doc-diff';
import { addWatermark, mergePdfs, splitPdf } from '../converter/pdf-tools';
import { compressPdf } from '../converter/pdf-compressor';
import { ConversionOptions, ConversionPreset, FileFormat, PdfWatermarkOptions } from '../types';
import { listPresets } from '../main/preset-store';
import { scanFolder } from '../main/folder-scanner';
import { runMcpStdio } from '../main/mcp-server';
import { loadSettings } from '../main/settings-store';
import { loadProjects, planProjectBuild, resolveProjectOptions, summarizeBuild } from '../main/project-store';

export interface CliRunOptions {
  userDataDir?: string;
  stderr?: (message: string) => void;
}

export interface CliRunResult {
  exitCode: 0 | 1 | 2;
  stdout: string;
}

/** 单一事实来源：动态输出格式，消除硬编码格式表（覆盖 v3.1 全部扩展格式） */
export function dynamicTargetFormats(): FileFormat[] {
  return getOutputFormats(createAdapterRegistry());
}

/** 与 Electron app.getPath('userData') 一致，便于 CLI 复用桌面端预设 */
export function defaultUserDataDir(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'file-convert-desk');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'file-convert-desk');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'file-convert-desk');
}

function optionsFromPreset(preset: ConversionPreset | undefined, target: FileFormat): Partial<ConversionOptions> {
  if (!preset) return {};
  return { ...preset.options, targetFormat: preset.targetFormat || target };
}

function parseTargetFormat(value: string | undefined): FileFormat | undefined {
  const formats = dynamicTargetFormats();
  return value && formats.includes(value as FileFormat) ? value as FileFormat : undefined;
}

/**
 * 执行 CLI 命令，返回退出码与应输出到 stdout 的文本。
 * 进度与错误日志通过 stderr 回调输出，--json 模式下 stdout 只含合法 JSON。
 */
export async function runCli(argv: string[], options: CliRunOptions = {}): Promise<CliRunResult> {
  const userDataDir = options.userDataDir || defaultUserDataDir();
  const log = options.stderr || (() => {});
  const [command, ...rest] = argv;
  const converter = new FileConverter();

  // v3.3 阶段 3：fcd mcp——标准换行分隔 JSON-RPC 2.0 stdio 服务（默认关闭 + 白名单保护）
  if (command === 'mcp') {
    const code = await runMcpStdio({
      userDataDir,
      isEnabled: () => loadSettings(userDataDir).mcpConfig.enabled === true,
      getAllowedDirs: () => loadSettings(userDataDir).mcpConfig.allowedDirs || []
    });
    return { exitCode: code === 0 ? 0 : 1, stdout: '' };
  }

  try {
    const parsed = parseArgs({
      args: rest,
      options: {
        target: { type: 'string', short: 't' },
        output: { type: 'string', short: 'o' },
        preset: { type: 'string' },
        'page-ranges': { type: 'string' },
        orientation: { type: 'string' },
        recursive: { type: 'boolean', default: true },
        concurrency: { type: 'string' },
        force: { type: 'boolean', default: false },
        text: { type: 'string' },
        'font-size': { type: 'string' },
        opacity: { type: 'string' },
        color: { type: 'string' },
        rotation: { type: 'string' },
        mode: { type: 'string' },
        json: { type: 'boolean', default: false }
      },
      allowPositionals: true
    });
    const { values, positionals } = parsed;
    const json = values.json === true;
    const fail = (message: string, exitCode: 0 | 1 | 2 = 1): CliRunResult => ({
      exitCode,
      stdout: json ? JSON.stringify({ error: message }) : `错误：${message}`
    });
    const emit = (payload: unknown, text: string): CliRunResult => ({
      exitCode: 0,
      stdout: json ? JSON.stringify(payload) : text
    });

    /* ========== v3.4 阶段 1：动态能力矩阵与文档/PDF/项目子命令 ========== */

    if (command === 'formats') {
      const outputFormats = dynamicTargetFormats();
      const capabilityTable = getCapabilityTable(createAdapterRegistry());
      return emit(
        { inputFormats: converter.getInputFormats(), outputFormats, capabilityTable },
        [
          `输入格式 (${converter.getInputFormats().length})：${converter.getInputFormats().join(', ')}`,
          `输出格式 (${outputFormats.length})：${outputFormats.join(', ')}`,
          ...Object.entries(capabilityTable).map(([k, v]) => `${k} → ${(v || []).join(', ')}`)
        ].join('\n')
      );
    }

    if (command === 'stats') {
      const input = positionals[0];
      if (!input) return fail('请提供要统计的文件路径');
      const summary = await analyzeDocuments([input]);
      const item = summary.items[0];
      return emit(
        { item, totals: summary.totals },
        item ? `${item.fileName}\t总字数 ${item.stats.totalWordCount}\t中文 ${item.stats.cjkChars}\t英文 ${item.stats.englishWords}\t阅读 ${item.stats.estimatedMinutes} 分钟` : '无法统计该文件'
      );
    }

    if (command === 'diff') {
      const [left, right] = positionals;
      if (!left || !right) return fail('请提供左右两份文件路径：fcd diff <left> <right>');
      const result = await diffDocuments(left, right);
      return emit(
        { summary: result.summary, truncated: result.truncated, leftLineCount: result.leftLineCount, rightLineCount: result.rightLineCount, lines: result.lines.slice(0, 50) },
        `新增 ${result.summary.addedLines} / 删除 ${result.summary.removedLines} / 修改 ${result.summary.modifiedLines} / 相同 ${result.summary.unchangedLines}`
      );
    }

    if (command === 'project') {
      const action = positionals[0];
      const projects = loadProjects(userDataDir);
      if (action === 'list') {
        return emit(
          { projects },
          projects.map(p => `${p.id}\t${p.name}\t${p.outputDir}\t${p.presetId}`).join('\n') || '（暂无项目）'
        );
      }
      if (action === 'run') {
        const key = positionals[1];
        if (!key) return fail('请提供项目 ID 或名称：fcd project run <id-or-name> [--force]');
        const project = projects.find(p => p.id === key || p.name === key);
        if (!project) return fail(`找不到项目：${key}`);
        const plan = planProjectBuild(project, values.force === true);
        const presetOptions = resolveProjectOptions(project, listPresets(userDataDir));
        const results: { inputPath: string; success: boolean; outputPath?: string; error?: string }[] = [];
        for (const inputPath of plan.toBuild) {
          log(`构建：${inputPath}`);
          try {
            const result = await converter.convert(inputPath, presetOptions, progress => log(`  ${progress.progress}% ${progress.message || ''}`));
            results.push({ inputPath, success: result.success, outputPath: result.outputPath, error: result.error });
            log(result.success ? `完成：${result.outputPath}` : `失败：${result.error}`);
          } catch (error) {
            results.push({ inputPath, success: false, error: error instanceof Error ? error.message : String(error) });
          }
        }
        const summary = summarizeBuild(plan, results);
        return {
          exitCode: summary.failed === 0 ? 0 : summary.converted === 0 ? 1 : 2,
          stdout: json ? JSON.stringify({ project, summary }) : `项目 ${project.name}：成功 ${summary.converted} / 跳过 ${summary.skipped} / 失败 ${summary.failed}`
        };
      }
      return fail('未知子命令，可用：fcd project list / run');
    }

    if (command === 'pdf') {
      const action = positionals[0];
      if (action === 'merge') {
        const inputs = positionals.slice(1);
        const output = values.output;
        if (inputs.length < 2 || !output) return fail('用法：fcd pdf merge <a.pdf> <b.pdf> ... -o <output.pdf>');
        const result = await mergePdfs(inputs, output);
        return emit({ outputPath: result, count: inputs.length }, result);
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
      return fail('未知子命令，可用：fcd pdf merge|split|compress|watermark');
    }

    if (command === 'presets') {
      if (positionals[0] !== 'list') return fail('未知子命令，可用：fcd presets list');
      const presets = listPresets(userDataDir);
      return emit(
        presets,
        presets.map(p => `${p.id}\t${p.name}\t${p.targetFormat}`).join('\n') || '（暂无预设）'
      );
    }

    const target = parseTargetFormat(values.target);
    if (command !== 'convert' && command !== 'batch') return fail('未知命令，可用：convert / batch / presets list / formats / stats / diff / project / pdf');
    if (!target) return fail(`请通过 -t 指定目标格式：${dynamicTargetFormats().join('/')}`);

    const presets = listPresets(userDataDir);
    const preset = values.preset ? presets.find(p => p.id === values.preset) : undefined;
    if (values.preset && !preset) return fail(`找不到预设：${values.preset}`);

    const baseOptions: ConversionOptions = {
      ...optionsFromPreset(preset, target),
      targetFormat: target,
      pageRanges: values['page-ranges'],
      pageOrientation: values.orientation === 'landscape' ? 'landscape' : 'portrait'
    };
    if (values.output) {
      if (command === 'convert' && values.output.toLowerCase().endsWith(`.${target}`)) {
        baseOptions.outputPath = values.output;
      } else {
        baseOptions.outputDir = values.output;
      }
    }

    const results: { input: string; success: boolean; outputPath?: string; error?: string }[] = [];
    let inputs: string[] = [];

    if (command === 'convert') {
      const input = positionals[0];
      if (!input) return fail('请提供输入文件路径');
      if (!SUPPORTED_EXTENSIONS.includes(path.extname(input).toLowerCase())) {
        return fail(`不支持的输入格式：${path.extname(input)}`);
      }
      inputs = [input];
    } else {
      const dir = positionals[0];
      if (!dir) return fail('请提供文件夹路径');
      const scanned = scanFolder(dir, 500);
      inputs = scanned.files.filter(file => SUPPORTED_EXTENSIONS.includes(path.extname(file).toLowerCase()));
      log(`扫描到 ${inputs.length} 个可转换文件${scanned.truncated ? '（已截断至 500 个）' : ''}`);
    }

    const concurrency = Math.max(1, Math.min(4, Number(values.concurrency) || 2));
    let next = 0;
    const worker = async () => {
      while (next < inputs.length) {
        const input = inputs[next++];
        log(`转换中：${input}`);
        try {
          const result = await converter.convert(input, {
            ...baseOptions,
            targetFormat: baseOptions.targetFormat || detectFormat(input)
          }, progress => log(`  ${progress.progress}% ${progress.message || ''}`));
          results.push({ input, success: result.success, outputPath: result.outputPath, error: result.error });
          log(result.success ? `完成：${result.outputPath}` : `失败：${result.error}`);
        } catch (error) {
          results.push({ input, success: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, inputs.length) }, worker));

    const failed = results.filter(r => !r.success).length;
    const summary = {
      total: results.length,
      succeeded: results.length - failed,
      failed
    };
    return {
      exitCode: failed === 0 ? 0 : failed === results.length ? 1 : 2,
      stdout: json
        ? JSON.stringify({ command, summary, results })
        : results.map(r => `${r.success ? 'OK' : 'FAIL'}\t${r.input}${r.outputPath ? `\t${r.outputPath}` : ''}${r.error ? `\t${r.error}` : ''}`).join('\n')
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 1, stdout: argv.includes('--json') ? JSON.stringify({ error: message }) : `错误：${message}` };
  }
}

/** CLI 入口：stdout 只输出结果，进度与错误走 stderr；mcp 子命令独占 stdio 不追加换行 */
export async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const result = await runCli(argv);
  if (argv[0] !== 'mcp' && result.stdout) process.stdout.write(`${result.stdout}\n`);
  process.exitCode = result.exitCode;
}

if (require.main === module) {
  void main();
}
