#!/usr/bin/env node
/**
 * 文件转换助手 CLI（fcd）薄入口与核心转换分发（v5.3 阶段 1 模块化瘦身）。
 * PDF / 工作台 / 自动化子命令分别由 src/cli/commands/{pdf,workbench,automation}.ts 承载。
 */
import * as os from 'os';
import * as path from 'path';
import { parseArgs } from 'util';
import { FileConverter, SUPPORTED_EXTENSIONS, detectFormat } from '../converter';
import { createAdapterRegistry, getCapabilityTable, getOutputFormats } from '../converter/adapters';
import { ConversionOptions, ConversionPreset, FileFormat } from '../types';
import { listPresets } from '../main/preset-store';
import { scanFolder } from '../main/folder-scanner';
import { runMcpStdio } from '../main/mcp-server';
import { loadSettings } from '../main/settings-store';
import { CLI_PARSE_OPTIONS, CliContext, CliParsedValues, CliRunOptions, CliRunResult } from './types';
import { handlePdfCommand } from './commands/pdf';
import { handleWorkbenchCommand } from './commands/workbench';
import { handleAutomationCommand } from './commands/automation';

export type { CliRunOptions, CliRunResult };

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
      options: CLI_PARSE_OPTIONS,
      allowPositionals: true
    });
    const values = parsed.values as CliParsedValues;
    const positionals = parsed.positionals;
    const json = values.json === true;
    const fail = (message: string, exitCode: 0 | 1 | 2 = 1): CliRunResult => ({
      exitCode,
      stdout: json ? JSON.stringify({ error: message }) : `错误：${message}`
    });
    const emit = (payload: unknown, text: string): CliRunResult => ({
      exitCode: 0,
      stdout: json ? JSON.stringify(payload) : text
    });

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

    const ctx: CliContext = { userDataDir, converter, values, positionals, json, log, fail, emit };

    const pdfHandled = await handlePdfCommand(command, ctx);
    if (pdfHandled) return pdfHandled;

    const workbenchHandled = await handleWorkbenchCommand(command, ctx);
    if (workbenchHandled) return workbenchHandled;

    const automationHandled = await handleAutomationCommand(command, ctx);
    if (automationHandled) return automationHandled;

    const target = parseTargetFormat(values.target);
    if (command !== 'convert' && command !== 'batch') {
      return fail('未知命令，可用：convert / batch / presets list / formats / stats / diff / project / pdf / mail-merge / search / preflight / bundle');
    }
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
