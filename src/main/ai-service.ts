import { AiConfig, AiTask } from '../types';

export const AI_CHUNK_SIZE = 6000;

export interface AiDiffLine {
  type: 'context' | 'added' | 'removed';
  text: string;
}

export interface AiApplyResult {
  accepted: boolean;
  content: string;
}

/** 关闭状态或空配置时返回 false；调用方据此保证零网络请求 */
export function isAiEnabled(config: AiConfig | undefined): boolean {
  if (!config || !config.enabled) return false;
  if (!config.baseUrl || !config.baseUrl.trim()) return false;
  if (!config.model || !config.model.trim()) return false;
  return true;
}

/** 按段落/章节边界分块，尽量在 AI_CHUNK_SIZE 内的换行处切分 */
export function splitIntoChunks(text: string, chunkSize: number = AI_CHUNK_SIZE): string[] {
  if (text.length <= chunkSize) return [text];
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > chunkSize) {
    const window = remaining.slice(0, chunkSize);
    const paragraphs = window.split('\n');
    let cut = window.lastIndexOf('\n');
    if (cut < chunkSize * 0.5) {
      // 没有合适段落边界时按句号切分，最后才硬切
      cut = Math.max(window.lastIndexOf('。'), window.lastIndexOf('. '), window.lastIndexOf('！'));
    }
    if (cut < chunkSize * 0.5) cut = chunkSize;
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).replace(/^\n/, '');
    void paragraphs;
  }
  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

const TASK_PROMPTS: Record<AiTask, string> = {
  'fix-ocr': '请校正以下 OCR 文本中的错别字、断行与标点，只输出校正后的正文，不要解释。',
  'structure-md': '请为以下纯文本补充 Markdown 标题与列表层级，只输出 Markdown 正文，不要解释。',
  'repair-table': '请将以下错乱的空格对齐文本整理为标准 Markdown 表格，只输出表格，不要解释。',
  summarize: '请在以下文本开头追加一段内容摘要（以“摘要：”开头），保持原文其余部分不变，只输出结果。'
};

export function buildPrompt(task: AiTask, chunk: string): string {
  return `${TASK_PROMPTS[task]}\n\n---\n${chunk}\n---`;
}

/** 行级 Diff：基于简单 LCS 生成增删高亮，供 AiDiffModal 展示 */
export function computeLineDiff(before: string, after: string): AiDiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lines: AiDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ type: 'context', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'removed', text: a[i] });
      i += 1;
    } else {
      lines.push({ type: 'added', text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) { lines.push({ type: 'removed', text: a[i] }); i += 1; }
  while (j < b.length) { lines.push({ type: 'added', text: b[j] }); j += 1; }
  return lines;
}

/** 应用 AI 结果：仅在用户确认后写入，未接受时原样保留原文 */
export function applyAiResult(original: string, result: AiApplyResult): string {
  return result.accepted ? result.content : original;
}

export interface AiRequestOptions {
  config: AiConfig;
  apiKey?: string;
  task: AiTask;
  content: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

/** 统一 OpenAI Chat Completions 协议请求（兼容 Ollama / LM Studio） */
export async function requestAiCompletion(options: AiRequestOptions): Promise<string> {
  if (!isAiEnabled(options.config)) {
    throw new Error('AI 辅助排版未启用，未发起任何网络请求');
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (!fetchImpl) throw new Error('当前环境不支持网络请求');

  const chunks = splitIntoChunks(options.content);
  const outputs: string[] = [];
  for (const chunk of chunks) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;
    const response = await fetchImpl(`${options.config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      signal: options.signal,
      body: JSON.stringify({
        model: options.config.model,
        messages: [
          { role: 'system', content: TASK_PROMPTS[options.task] },
          { role: 'user', content: chunk }
        ],
        temperature: 0.2
      })
    });
    if (!response.ok) throw new Error(`AI 服务返回错误：${response.status}`);
    const data = await response.json() as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new Error('AI 服务返回内容格式不正确');
    outputs.push(text);
  }
  return outputs.join('\n');
}

/** 连接探测：仅发送一条极短消息，用于“测试连接”按钮 */
export async function testAiConnection(options: {
  config: AiConfig;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; message: string }> {
  if (!isAiEnabled(options.config)) {
    return { ok: false, message: 'AI 辅助排版未启用，未发起任何网络请求' };
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (!fetchImpl) return { ok: false, message: '当前环境不支持网络请求' };

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;
  try {
    const response = await fetchImpl(`${options.config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: options.config.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 4
      })
    });
    if (!response.ok) return { ok: false, message: `AI 服务返回错误：${response.status}` };
    const data = await response.json() as { choices?: { message?: { content?: string } }[] };
    if (!Array.isArray(data.choices)) return { ok: false, message: 'AI 服务返回内容格式不正确' };
    return { ok: true, message: '连接成功' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '无法连接 AI 服务' };
  }
}

/** 读取适合 AI 后处理的纯文本输出（限制体积，避免超大文件阻塞） */
export const AI_TEXT_EXTENSIONS = ['.md', '.markdown', '.txt', '.html', '.htm', '.csv'];
export const AI_MAX_INPUT_BYTES = 2 * 1024 * 1024;
