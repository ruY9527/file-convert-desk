/**
 * v3.3 阶段 3：可选本地 MCP Server（标准换行分隔 JSON-RPC 2.0 stdio，零重型依赖）。
 * 安全铁律：
 * 1. 默认 enabled: false、allowedDirs: []，绝不因启动 CLI 自动放行任何路径；
 * 2. 涉及文件路径的工具调用必须经 path.resolve 严格落在白名单目录内（Windows 大小写不敏感、
 *    防 .. 穿越与软链越界）；白名单为空或越界一律拒绝并返回明确错误；
 * 3. 仅 stdio 通信，不监听任何端口、不发起网络请求、不落敏感到日志。
 * v3.5 阶段 4：扩展至 12 个原子工具（新增 search_documents / mail_merge，严格复用 allowedDirs 白名单）。
 */
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import { FileConverter } from '../converter';
import { getCapabilityTable, createAdapterRegistry, getOutputFormats } from '../converter/adapters';
import { analyzeDocuments } from '../converter/doc-stats';
import { diffDocuments } from '../converter/doc-diff';
import { mergePdfs, splitPdf } from '../converter/pdf-tools';
import { compressPdf } from '../converter/pdf-compressor';
import { applyRedactions, RedactRuleConfig, scanSensitiveText } from '../converter/redact-service';
import { searchDocuments } from '../converter/doc-search';
import { extractPdfFormsToTable, inspectPdfForm, PdfFormExtractFormat } from '../converter/pdf-form';
import { mergeTables } from '../converter/table-workbench';
import { runMailMerge, MailMergeTargetFormat, MAIL_MERGE_TARGET_FORMATS } from '../converter/mail-merge';
import { FileFormat } from '../types';
import { listPresets } from './preset-store';
import { expandProjectSources, loadProjects, planProjectBuild, resolveProjectOptions, summarizeBuild } from './project-store';

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MCP_SERVER_NAME = 'file-convert-desk';
export const MCP_MAX_LINE_BYTES = 256 * 1024;

/** MCP redact_text 默认启用全部内置脱敏规则（.opt-in 语义由调用方按需覆盖） */
export const DEFAULT_MCP_REDACT_RULES: RedactRuleConfig = {
  phone: true, 'id-card': true, email: true, 'bank-card': true, ip: true
};

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'convert_document',
    description: '将白名单目录内的文档转换为目标格式，输出到白名单目录内',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的源文件绝对路径' },
        targetFormat: { type: 'string', description: '目标格式，如 pdf / docx / md / html / txt / xlsx / csv' },
        outputDir: { type: 'string', description: '可选：白名单目录内的输出目录' },
        presetId: { type: 'string', description: '可选：预设 ID' },
        pageRanges: { type: 'string', description: '可选：PDF 页码范围，如 1-3, 5' }
      },
      required: ['inputPath', 'targetFormat']
    }
  },
  {
    name: 'get_document_stats',
    description: '统计白名单目录内文档的字数、字符数、段落与预计阅读时长',
    inputSchema: {
      type: 'object',
      properties: { inputPath: { type: 'string', description: '白名单目录内的文件绝对路径' } },
      required: ['inputPath']
    }
  },
  {
    name: 'extract_pdf_pages',
    description: '按页码范围提取或拆分白名单目录内的 PDF 页面',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的 PDF 路径' },
        pageRanges: { type: 'string', description: '页码范围，如 1-3, 5' },
        outputDir: { type: 'string', description: '白名单目录内的输出目录' },
        mode: { type: 'string', enum: ['extract-single', 'split-multiple'], description: '提取合并或逐页拆分' }
      },
      required: ['inputPath', 'pageRanges', 'outputDir']
    }
  },
  {
    name: 'redact_text',
    description: '纯内存脱敏文本（手机号/身份证/邮箱/银行卡/IP/自定义），不写盘、不回传原始敏感内容',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '待脱敏文本' },
        rules: { type: 'object', description: '可选：启用的规则开关，如 { "phone": true, "email": true }' }
      },
      required: ['text']
    }
  },
  {
    name: 'diff_documents',
    description: '对比白名单目录内两份文档的行级差异，返回摘要与前 50 条差异行',
    inputSchema: {
      type: 'object',
      properties: {
        leftPath: { type: 'string', description: '左侧文件绝对路径' },
        rightPath: { type: 'string', description: '右侧文件绝对路径' }
      },
      required: ['leftPath', 'rightPath']
    }
  },
  {
    name: 'list_presets',
    description: '列出可用转换预设（无需参数，不访问文件系统路径）',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'list_supported_formats',
    description: '返回动态能力表（输入格式到目标格式列表）',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'merge_pdfs',
    description: '将白名单目录内多个 PDF 合并为一个 PDF，输出到白名单目录内',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的 PDF 绝对路径列表' },
        outputPath: { type: 'string', description: '白名单目录内的输出 PDF 路径' }
      },
      required: ['inputPaths', 'outputPath']
    }
  },
  {
    name: 'compress_pdf',
    description: '压缩白名单目录内的 PDF 并输出到白名单目录内',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的 PDF 路径' },
        outputPath: { type: 'string', description: '白名单目录内的输出 PDF 路径' },
        preset: { type: 'string', enum: ['light', 'balanced', 'extreme'], description: '压缩预设，默认 balanced' }
      },
      required: ['inputPath', 'outputPath']
    }
  },
  {
    name: 'run_project',
    description: '执行项目增量/全量构建；项目所有 sources（含展开路径）与 outputDir 必须全部在白名单内',
    inputSchema: {
      type: 'object',
      properties: {
        projectIdOrName: { type: 'string', description: '项目 ID 或名称' },
        force: { type: 'boolean', description: '是否忽略增量指纹全量重建' }
      },
      required: ['projectIdOrName']
    }
  },
  {
    name: 'search_documents',
    description: '跨格式离线检索白名单目录内的文档（PDF/DOCX/XLSX/PPTX/EPUB/MD/HTML/TXT/CSV/JSON/YAML），返回命中位置与摘要',
    inputSchema: {
      type: 'object',
      properties: {
        targetPath: { type: 'string', description: '白名单目录内的文件或目录绝对路径' },
        query: { type: 'string', description: '检索关键词或正则表达式' },
        isRegex: { type: 'boolean', description: '可选：是否按正则表达式检索' },
        ignoreCase: { type: 'boolean', description: '可选：忽略大小写' },
        extensions: { type: 'array', items: { type: 'string' }, description: '可选：扩展名过滤，如 ["pdf", "docx"]' },
        maxHits: { type: 'number', description: '可选：每个文件最大命中数，默认 50' }
      },
      required: ['targetPath', 'query']
    }
  },
  {
    name: 'mail_merge',
    description: '离线模板批量生成：DOCX/MD/HTML 模板 + XLSX/CSV/JSON 数据表，按行批量输出 PDF/DOCX/HTML/MD 到白名单目录内',
    inputSchema: {
      type: 'object',
      properties: {
        templatePath: { type: 'string', description: '白名单目录内的模板路径（.docx/.md/.html）' },
        dataPath: { type: 'string', description: '白名单目录内的数据表路径（.xlsx/.csv/.json）' },
        targetFormat: { type: 'string', enum: ['pdf', 'docx', 'html', 'md'], description: '目标输出格式' },
        outputDir: { type: 'string', description: '白名单目录内的输出目录' },
        nameTemplate: { type: 'string', description: '可选：文件名模板，如 {{部门}}-{{姓名}}' },
        maxRows: { type: 'number', description: '可选：最大生成行数（默认 1000）' }
      },
      required: ['templatePath', 'dataPath', 'targetFormat', 'outputDir']
    }
  },
  {
    name: 'inspect_pdf_form',
    description: '读取白名单目录内 PDF 的 AcroForm 表单字段列表与当前值，并检测是否为 XFA 表单',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的 PDF 绝对路径' }
      },
      required: ['inputPath']
    }
  },
  {
    name: 'extract_pdf_forms_to_table',
    description: '批量提取白名单目录内多份已填写 PDF 表单的字段并汇总导出为 CSV/XLSX/JSON',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的 PDF 表单路径列表' },
        outputPath: { type: 'string', description: '白名单目录内的输出表格路径' },
        format: { type: 'string', enum: ['csv', 'xlsx', 'json'], description: '输出格式，默认 xlsx' },
        escapeFormulaInjection: { type: 'boolean', description: '可选：是否对 = + - @ 开头单元格转义防公式注入' }
      },
      required: ['inputPaths', 'outputPath']
    }
  },
  {
    name: 'merge_tables',
    description: '合并白名单目录内的多份 Excel/CSV/TSV/JSON 表格（纵向列头对齐或多 Sheet）',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的表格文件路径列表（至少 2 个）' },
        outputPath: { type: 'string', description: '白名单目录内的输出文件路径' },
        mode: { type: 'string', enum: ['vertical', 'multi-sheet'], description: '合并模式，默认 vertical' },
        includeSourceColumn: { type: 'boolean', description: '可选：纵向合并时附带 _source_file 列' }
      },
      required: ['inputPaths', 'outputPath']
    }
  }
];

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export interface McpToolDeps {
  userDataDir: string;
  isEnabled: () => boolean;
  getAllowedDirs: () => string[];
  version?: string;
  converter?: FileConverter;
}

export class McpSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpSecurityError';
  }
}

function caseFold(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

export function isPathContained(child: string, parent: string): boolean {
  const sep = process.platform === 'win32' ? '\\' : path.sep;
  const c = caseFold(child);
  const p = caseFold(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
}

function resolvePath(target: string): string {
  return process.platform === 'win32' ? path.win32.resolve(target) : path.resolve(target);
}

const isContained = isPathContained;

/**
 * 严格校验路径是否落在白名单目录内。
 * - 词法层面：path.resolve 归一化后严格前缀匹配（自动阻断 .. 穿越与同前缀误判，如 /a/b2 不属于 /a/b）；
 * - 真实路径层面：对已存在路径用 fs.realpathSync 复核，阻断软链/ junction 越界；
 * - 目标尚不存在（如输出文件）时，向上找到最近存在的父目录做 realpath 复核。
 */
export function isPathInAllowedDirs(targetPath: string, allowedDirs: string[]): boolean {
  if (typeof targetPath !== 'string' || !targetPath.trim() || targetPath.includes('\0')) return false;
  if (!Array.isArray(allowedDirs) || allowedDirs.length === 0) return false;
  const resolved = resolvePath(targetPath);
  for (const dir of allowedDirs) {
    if (typeof dir !== 'string' || !dir.trim() || dir.includes('\0')) continue;
    const allowed = resolvePath(dir);
    if (!isContained(resolved, allowed)) continue;
    try {
      const realAllowed = fs.realpathSync(allowed);
      const realTarget = fs.realpathSync(resolved);
      if (isContained(realTarget, realAllowed)) return true;
    } catch {
      // 目标可能尚不存在：校验最近存在的祖先目录的真实路径
      let cursor = path.dirname(resolved);
      try {
        const realAllowed = fs.realpathSync(allowed);
        for (;;) {
          try {
            const realParent = fs.realpathSync(cursor);
            if (isContained(realParent, realAllowed)) return true;
            break;
          } catch {
            const next = path.dirname(cursor);
            if (next === cursor) break;
            cursor = next;
          }
        }
      } catch {
        // 白名单目录本身不存在则不放行
      }
    }
  }
  return false;
}

/** 白名单校验失败时抛出明确错误 */
export function assertAllowedPath(targetPath: string, allowedDirs: string[]): string {
  if (!Array.isArray(allowedDirs) || allowedDirs.length === 0) {
    throw new McpSecurityError('拒绝访问：MCP 白名单目录为空，请先在「设置 → 本地服务 / MCP」添加允许目录');
  }
  if (!isPathInAllowedDirs(targetPath, allowedDirs)) {
    throw new McpSecurityError('拒绝访问：路径不在 MCP 白名单目录内（已阻止 .. 穿越或软链越界）');
  }
  return resolvePath(targetPath);
}

function stringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || !value.trim()) throw new Error(`缺少必需字符串参数：${key}`);
  return value;
}

function toolSuccess(payload: unknown): { content: { type: 'text'; text: string }[]; isError: boolean } {
  return { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: false };
}

/** 执行单个 MCP 工具（已由调用方验证 enabled） */
export async function callMcpTool(name: string, args: Record<string, unknown>, deps: McpToolDeps): Promise<unknown> {
  const allowedDirs = deps.getAllowedDirs();
  const converter = deps.converter || new FileConverter();
  const outputFormats = getOutputFormats(converter.adapters);

  switch (name) {
    case 'convert_document': {
      const inputPath = assertAllowedPath(stringArg(args, 'inputPath'), allowedDirs);
      const targetFormat = stringArg(args, 'targetFormat') as FileFormat;
      if (!outputFormats.includes(targetFormat)) throw new Error(`不支持的目标格式：${targetFormat}`);
      const outputDir = typeof args.outputDir === 'string' && args.outputDir.trim()
        ? assertAllowedPath(args.outputDir, allowedDirs) : undefined;
      const presetId = typeof args.presetId === 'string' ? args.presetId : undefined;
      const preset = presetId ? listPresets(deps.userDataDir).find(p => p.id === presetId) : undefined;
      if (presetId && !preset) throw new Error(`找不到预设：${presetId}`);
      const result = await converter.convert(inputPath, {
        ...(preset?.options || {}),
        targetFormat,
        outputDir,
        pageRanges: typeof args.pageRanges === 'string' ? args.pageRanges : undefined,
        conflictStrategy: 'auto-number'
      });
      return toolSuccess({ success: result.success, outputPath: result.outputPath, error: result.error });
    }
    case 'get_document_stats': {
      const inputPath = assertAllowedPath(stringArg(args, 'inputPath'), allowedDirs);
      const summary = await analyzeDocuments([inputPath]);
      return toolSuccess({ item: summary.items[0], totals: summary.totals });
    }
    case 'extract_pdf_pages': {
      const inputPath = assertAllowedPath(stringArg(args, 'inputPath'), allowedDirs);
      const pageRanges = stringArg(args, 'pageRanges');
      const outputDir = assertAllowedPath(stringArg(args, 'outputDir'), allowedDirs);
      const mode = args.mode === 'split-multiple' ? 'split-multiple' : 'extract-single';
      const outputs = await splitPdf(inputPath, pageRanges, outputDir, mode);
      return toolSuccess({ outputs });
    }
    case 'redact_text': {
      const text = stringArg(args, 'text');
      const rules = (args.rules && typeof args.rules === 'object'
        ? args.rules : DEFAULT_MCP_REDACT_RULES) as RedactRuleConfig;
      const matches = scanSensitiveText(text, rules);
      const redactedText = applyRedactions(text, matches);
      // 仅返回规则/位置/替换长度，绝不回传原始敏感片段
      return toolSuccess({
        redactedText,
        matches: matches.map(m => ({ rule: m.rule, start: m.start, end: m.end, replacement: m.replacement }))
      });
    }
    case 'diff_documents': {
      const leftPath = assertAllowedPath(stringArg(args, 'leftPath'), allowedDirs);
      const rightPath = assertAllowedPath(stringArg(args, 'rightPath'), allowedDirs);
      const result = await diffDocuments(leftPath, rightPath);
      return toolSuccess({
        summary: result.summary,
        truncated: result.truncated,
        leftLineCount: result.leftLineCount,
        rightLineCount: result.rightLineCount,
        lines: result.lines.slice(0, 50)
      });
    }
    case 'list_presets': {
      return toolSuccess({ presets: listPresets(deps.userDataDir) });
    }
    case 'list_supported_formats': {
      return toolSuccess({ capabilities: getCapabilityTable(createAdapterRegistry()) });
    }
    case 'merge_pdfs': {
      const rawInputs = args.inputPaths;
      if (!Array.isArray(rawInputs) || rawInputs.length < 2 || rawInputs.length > 50
        || !rawInputs.every(p => typeof p === 'string' && p.trim())) {
        throw new Error('inputPaths 需包含 2~50 个 PDF 路径');
      }
      const inputPaths = rawInputs.map(p => assertAllowedPath(p as string, allowedDirs));
      const outputPath = assertAllowedPath(stringArg(args, 'outputPath'), allowedDirs);
      const result = await mergePdfs(inputPaths, outputPath);
      return toolSuccess({ outputPath: result, count: inputPaths.length });
    }
    case 'compress_pdf': {
      const inputPath = assertAllowedPath(stringArg(args, 'inputPath'), allowedDirs);
      const outputPath = assertAllowedPath(stringArg(args, 'outputPath'), allowedDirs);
      const preset = args.preset === 'light' || args.preset === 'extreme' ? args.preset : 'balanced';
      const result = await compressPdf({ inputPath, outputPath, preset });
      return toolSuccess(result);
    }
    case 'run_project': {
      const key = stringArg(args, 'projectIdOrName');
      const project = loadProjects(deps.userDataDir).find(p => p.id === key || p.name === key);
      if (!project) throw new Error(`找不到项目：${key}`);
      // 安全铁律：逐一校验项目 sources、扫描展开后的全部文件路径、outputDir 与历史指纹输出路径
      const sourcePaths = project.sources.map(source => assertAllowedPath(source, allowedDirs));
      for (const expanded of expandProjectSources(project)) assertAllowedPath(expanded, allowedDirs);
      const outputDir = assertAllowedPath(project.outputDir, allowedDirs);
      for (const fp of Object.values(project.fileFingerprints)) {
        if (fp.outputPath) assertAllowedPath(fp.outputPath, allowedDirs);
      }
      const plan = planProjectBuild({ ...project, sources: sourcePaths, outputDir }, args.force === true);
      const options = resolveProjectOptions({ ...project, sources: sourcePaths, outputDir }, listPresets(deps.userDataDir));
      const results: { inputPath: string; success: boolean; outputPath?: string; error?: string }[] = [];
      for (const inputPath of plan.toBuild) {
        try {
          const result = await converter.convert(inputPath, options);
          results.push({ inputPath, success: result.success, outputPath: result.outputPath, error: result.error });
        } catch (error) {
          results.push({ inputPath, success: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
      const summary = summarizeBuild(plan, results);
      return toolSuccess({ projectId: project.id, projectName: project.name, summary });
    }
    case 'search_documents': {
      const targetPath = assertAllowedPath(stringArg(args, 'targetPath'), allowedDirs);
      const query = stringArg(args, 'query');
      const extensions = Array.isArray(args.extensions)
        ? args.extensions.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined;
      const maxHits = typeof args.maxHits === 'number' && Number.isFinite(args.maxHits) && args.maxHits > 0
        ? Math.floor(args.maxHits) : undefined;
      const result = await searchDocuments({
        inputPaths: [targetPath],
        query,
        isRegex: args.isRegex === true,
        ignoreCase: args.ignoreCase === true,
        extensions,
        maxHitsPerFile: maxHits
      });
      return toolSuccess(result);
    }
    case 'mail_merge': {
      const templatePath = assertAllowedPath(stringArg(args, 'templatePath'), allowedDirs);
      const dataPath = assertAllowedPath(stringArg(args, 'dataPath'), allowedDirs);
      const outputDir = assertAllowedPath(stringArg(args, 'outputDir'), allowedDirs);
      const rawTarget = stringArg(args, 'targetFormat').toLowerCase();
      if (!MAIL_MERGE_TARGET_FORMATS.includes(rawTarget as MailMergeTargetFormat)) {
        throw new Error(`targetFormat 仅支持 ${MAIL_MERGE_TARGET_FORMATS.join(' / ')}`);
      }
      const maxRows = typeof args.maxRows === 'number' && Number.isFinite(args.maxRows) && args.maxRows >= 1
        ? Math.floor(args.maxRows) : undefined;
      const result = await runMailMerge({
        templatePath,
        dataPath,
        targetFormat: rawTarget as MailMergeTargetFormat,
        outputDir,
        nameTemplate: typeof args.nameTemplate === 'string' ? args.nameTemplate : undefined,
        maxRows
      });
      return toolSuccess(result);
    }
    case 'inspect_pdf_form': {
      const inputPath = assertAllowedPath(stringArg(args, 'inputPath'), allowedDirs);
      return toolSuccess(await inspectPdfForm(inputPath));
    }
    case 'extract_pdf_forms_to_table': {
      const rawInputs = Array.isArray(args.inputPaths) ? args.inputPaths : [];
      if (rawInputs.length === 0 || !rawInputs.every(p => typeof p === 'string' && p.trim())) {
        throw new Error('参数 inputPaths 至少需要 1 个有效 PDF 路径');
      }
      const inputPaths = rawInputs.map(item => assertAllowedPath(item as string, allowedDirs));
      const outputPath = assertAllowedPath(stringArg(args, 'outputPath'), allowedDirs);
      const formatRaw = typeof args.format === 'string' ? args.format.toLowerCase() : 'xlsx';
      if (!['csv', 'xlsx', 'json'].includes(formatRaw)) throw new Error(`不支持的汇总格式：${formatRaw}`);
      return toolSuccess(await extractPdfFormsToTable({
        inputPaths,
        outputPath,
        format: formatRaw as PdfFormExtractFormat,
        escapeFormulaInjection: args.escapeFormulaInjection === true
      }));
    }
    case 'merge_tables': {
      const rawInputs = Array.isArray(args.inputPaths) ? args.inputPaths : [];
      if (rawInputs.length < 2 || !rawInputs.every(p => typeof p === 'string' && p.trim())) {
        throw new Error('参数 inputPaths 至少需要 2 个有效表格路径');
      }
      const inputPaths = rawInputs.map(item => assertAllowedPath(item as string, allowedDirs));
      const outputPath = assertAllowedPath(stringArg(args, 'outputPath'), allowedDirs);
      const mode = args.mode === 'multi-sheet' ? 'multi-sheet' : 'vertical';
      return toolSuccess(await mergeTables({
        inputPaths,
        outputPath,
        mode,
        includeSourceColumn: args.includeSourceColumn !== false
      }));
    }
    default:
      throw new Error(`未知工具：${name}`);
  }
}

/** 处理单条 JSON-RPC 2.0 消息；通知类消息返回 null */
export async function handleMcpRequest(request: unknown, deps: McpToolDeps): Promise<JsonRpcResponse | null> {
  if (!request || typeof request !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const req = request as JsonRpcRequest;
  const id = req.id === undefined ? null : req.id;
  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request' } };
  }

  switch (req.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0', id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: MCP_SERVER_NAME, version: deps.version || '3.6.0' }
        }
      };
    case 'notifications/initialized':
      return null;
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    case 'tools/call': {
      const params = req.params || {};
      const name = typeof params.name === 'string' ? params.name : '';
      const args = params.arguments && typeof params.arguments === 'object'
        ? params.arguments as Record<string, unknown> : {};
      if (!deps.isEnabled()) {
        return toolFailureResponse(id, '拒绝执行：本地 MCP Server 未启用，请先在「设置 → 本地服务 / MCP」打开开关');
      }
      try {
        const result = await callMcpTool(name, args, deps);
        return { jsonrpc: '2.0', id, result };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return toolFailureResponse(id, message);
      }
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req.method}` } };
  }
}

function toolFailureResponse(id: string | number | null, message: string): JsonRpcResponse {
  return {
    jsonrpc: '2.0', id,
    result: { content: [{ type: 'text', text: message }], isError: true }
  };
}

/** stdio 传输：逐行读取 JSON-RPC 请求并逐行写回响应 */
export async function runMcpStdio(
  deps: McpToolDeps,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout
): Promise<number> {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (Buffer.byteLength(trimmed, 'utf-8') > MCP_MAX_LINE_BYTES) {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } })}\n`);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      continue;
    }
    const response = await handleMcpRequest(parsed, deps);
    if (response) output.write(`${JSON.stringify(response)}\n`);
  }
  return 0;
}

/** 一键复制用的 MCP 客户端配置 JSON（自动填入可执行路径与子命令） */
export interface McpClientConfig {
  mcpServers: Record<string, { command: string; args: string[]; env?: Record<string, string> }>;
}

export function buildMcpClientConfig(options: {
  execPath?: string;
  cliPath?: string;
  /** 是否在 Electron 运行时（需 ELECTRON_RUN_AS_NODE=1 让 Electron 以纯 Node 方式跑 CLI） */
  electronRuntime?: boolean;
  packaged?: boolean;
} = {}): McpClientConfig {
  const execPath = options.execPath || process.execPath;
  const cliPath = options.cliPath || path.resolve(__dirname, '../cli/index.js');
  const entry: McpClientConfig['mcpServers'][string] = {
    command: execPath,
    args: [cliPath, 'mcp']
  };
  if (options.electronRuntime || options.packaged) {
    entry.env = { ELECTRON_RUN_AS_NODE: '1' };
  }
  return { mcpServers: { [MCP_SERVER_NAME]: entry } };
}
