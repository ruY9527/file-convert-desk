import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AiConfig, DEFAULT_AI_CONFIG, WatchFolderRule } from '../src/types';
import {
  AI_CHUNK_SIZE, buildPrompt, computeLineDiff, applyAiResult, isAiEnabled,
  requestAiCompletion, splitIntoChunks, testAiConnection
} from '../src/main/ai-service';
import {
  WatchManager, createDeduplicator, getFingerprint, isRuleValid, isStable,
  isTempOrHidden, shouldProcess
} from '../src/main/watch-folder';

const enabledConfig: AiConfig = {
  enabled: true,
  baseUrl: 'http://localhost:11434/v1',
  model: 'qwen2.5:7b',
  tasks: ['fix-ocr', 'structure-md']
};

function mockFetch(reply: unknown, ok = true, status = 200): jest.Mock {
  return jest.fn().mockResolvedValue({
    ok,
    status,
    json: async () => reply
  } as unknown as Response);
}

describe('AI 可选后处理：默认关闭零请求', () => {
  test('默认配置与关闭状态一律判定为未启用', () => {
    expect(isAiEnabled(DEFAULT_AI_CONFIG)).toBe(false);
    expect(isAiEnabled(undefined)).toBe(false);
    expect(isAiEnabled({ ...enabledConfig, enabled: false })).toBe(false);
    expect(isAiEnabled({ ...enabledConfig, baseUrl: '   ' })).toBe(false);
    expect(isAiEnabled({ ...enabledConfig, model: '' })).toBe(false);
    expect(isAiEnabled(enabledConfig)).toBe(true);
  });

  test('关闭时 requestAiCompletion 与 testAiConnection 均不发起任何网络请求', async () => {
    const fetchImpl = mockFetch({ choices: [{ message: { content: 'x' } }] });
    await expect(requestAiCompletion({
      config: DEFAULT_AI_CONFIG, task: 'fix-ocr', content: 'abc', fetchImpl
    })).rejects.toThrow(/未启用/);
    const conn = await testAiConnection({ config: DEFAULT_AI_CONFIG, fetchImpl });
    expect(conn.ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('分块在段落边界切分且完整保留原文', () => {
    const paragraphs = Array.from({ length: 10 }, (_, i) => `第${i}段内容`.repeat(120));
    const text = paragraphs.join('\n');
    const chunks = splitIntoChunks(text, 1200);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(c => c.length <= AI_CHUNK_SIZE + 200 || c.length <= 1200)).toBe(true);
    expect(chunks.join('\n').replace(/\n+/g, '')).toBe(text.replace(/\n+/g, ''));
    expect(splitIntoChunks('短文本', 1200)).toEqual(['短文本']);
  });

  test('buildPrompt 包含任务指令与分块正文', () => {
    const prompt = buildPrompt('fix-ocr', '测试正文');
    expect(prompt).toContain('OCR');
    expect(prompt).toContain('测试正文');
  });

  test('启用时按 OpenAI Chat Completions 协议请求并携带 Bearer 密钥', async () => {
    const fetchImpl = mockFetch({ choices: [{ message: { content: '已校正' } }] });
    const output = await requestAiCompletion({
      config: enabledConfig, apiKey: 'secret-token', task: 'fix-ocr', content: '原始正文', fetchImpl
    });
    expect(output).toBe('已校正');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer secret-token');
    expect(JSON.parse(init.body).model).toBe('qwen2.5:7b');
  });

  test('testAiConnection 区分成功与错误状态', async () => {
    const ok = await testAiConnection({
      config: enabledConfig, fetchImpl: mockFetch({ choices: [] })
    });
    expect(ok.ok).toBe(true);
    const bad = await testAiConnection({
      config: enabledConfig, fetchImpl: mockFetch({}, false, 500)
    });
    expect(bad.ok).toBe(false);
    expect(bad.message).toContain('500');
  });

  test('行级 Diff 生成增删高亮，且仅在用户接受后才写回', () => {
    const diff = computeLineDiff('第一行\n第二行\n第三行', '第一行\n第二行已改\n第三行\n新增行');
    expect(diff.some(line => line.type === 'context' && line.text === '第一行')).toBe(true);
    expect(diff.some(line => line.type === 'removed' && line.text === '第二行')).toBe(true);
    expect(diff.some(line => line.type === 'added' && line.text === '第二行已改')).toBe(true);
    expect(diff.some(line => line.type === 'added' && line.text === '新增行')).toBe(true);

    expect(applyAiResult('原文', { accepted: false, content: '改写' })).toBe('原文');
    expect(applyAiResult('原文', { accepted: true, content: '改写' })).toBe('改写');
  });
});

describe('热文件夹规则与去重', () => {
  const rule = (overrides: Partial<WatchFolderRule> = {}): WatchFolderRule => ({
    id: 'r1', enabled: true, inputDir: '/data/in', outputDir: '/data/out', presetId: 'p1', ...overrides
  });

  test('忽略隐藏文件、Office 锁文件与常见临时下载文件', () => {
    ['.DS_Store', '~$doc.docx', '~ $temp.docx', 'a.tmp', 'b.part', 'c.crdownload', 'd.partial']
      .forEach(name => expect(isTempOrHidden(name)).toBe(true));
    ['report.pdf', '笔记.md', '数据.xlsx'].forEach(name => expect(isTempOrHidden(name)).toBe(false));
  });

  test('禁止输入/输出目录相同或互相嵌套导致死循环', () => {
    expect(isRuleValid(rule({ inputDir: '/data/in', outputDir: '/data/in' })).valid).toBe(false);
    expect(isRuleValid(rule({ inputDir: '/data/in', outputDir: '/data/in/sub' })).valid).toBe(false);
    expect(isRuleValid(rule({ inputDir: '/data/in/sub', outputDir: '/data/in' })).valid).toBe(false);
    expect(isRuleValid(rule({ inputDir: '', outputDir: '/data/out' })).valid).toBe(false);
    expect(isRuleValid(rule())).toEqual({ valid: true });
  });

  test('指纹去重对同一文件同一大小只放行一次，修改后重新放行', () => {
    const dedup = createDeduplicator();
    const a = { size: 100, mtimeMs: 1000 };
    expect(dedup.seen('/data/in/a.md', a)).toBe(false);
    expect(dedup.seen('/data/in/a.md', a)).toBe(true);
    expect(dedup.seen('/data/in/a.md', { size: 200, mtimeMs: 2000 })).toBe(false);
    expect(dedup.size()).toBe(1);
    dedup.clear();
    expect(dedup.size()).toBe(0);
  });

  test('isStable 要求两次采样文件大小一致且文件存在', () => {
    expect(isStable(null, { size: 10, mtimeMs: 1 })).toBe(false);
    expect(isStable({ size: 10, mtimeMs: 1 }, { size: 20, mtimeMs: 2 })).toBe(false);
    expect(isStable({ size: 10, mtimeMs: 1 }, { size: 10, mtimeMs: 2 })).toBe(true);
  });

  test('shouldProcess 综合规则启停、临时文件、稳定检测与去重', () => {
    const dedup = createDeduplicator();
    const fp = { size: 10, mtimeMs: 1 };
    expect(shouldProcess('/data/in/a.md', rule({ enabled: false }), fp, fp, dedup)).toBe(false);
    expect(shouldProcess('/data/in/~$a.md', rule(), fp, fp, dedup)).toBe(false);
    expect(shouldProcess('/data/in/a.md', rule(), fp, { size: 20, mtimeMs: 2 }, dedup)).toBe(false);
    expect(shouldProcess('/data/in/a.md', rule(), fp, fp, dedup)).toBe(true);
    expect(shouldProcess('/data/in/a.md', rule(), fp, fp, dedup)).toBe(false);
  });

  test('WatchManager 监听稳定文件、忽略临时文件并正确释放 watcher', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-watch-'));
    const inputDir = path.join(tmp, 'in');
    const outputDir = path.join(tmp, 'out');
    fs.mkdirSync(inputDir);
    fs.mkdirSync(outputDir);
    const manager = new WatchManager();
    const events: string[] = [];
    try {
      const started = manager.start(rule({ inputDir, outputDir }), event => events.push(event.filePath));
      expect(started.started).toBe(true);
      expect(manager.getActiveRuleIds()).toEqual(['r1']);

      // 临时文件不应触发
      fs.writeFileSync(path.join(inputDir, '~$draft.tmp'), 'temp');
      // 稳定文件在 800ms 后触发一次
      const target = path.join(inputDir, 'note.md');
      fs.writeFileSync(target, 'hello');
      await new Promise(resolve => setTimeout(resolve, 1100));
      expect(getFingerprint(target)).toEqual({ size: 5, mtimeMs: expect.any(Number) });
      expect(events).toEqual([target]);

      // 内容变化（大小不同）视为新文件，再次触发
      fs.writeFileSync(target, 'hello world');
      await new Promise(resolve => setTimeout(resolve, 1000));
      expect(events).toEqual([target, target]);

      manager.stopAll();
      expect(manager.activeCount).toBe(0);
      expect(manager.getActiveRuleIds()).toEqual([]);

      // 停止监听后不再触发
      fs.writeFileSync(path.join(inputDir, 'after-stop.md'), 'ignored');
      await new Promise(resolve => setTimeout(resolve, 1000));
      expect(events).toHaveLength(2);
    } finally {
      manager.stopAll();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('WatchManager 拒绝非法规则', () => {
    const manager = new WatchManager();
    expect(manager.start(rule({ inputDir: '/same', outputDir: '/same' }), () => {}).started).toBe(false);
    expect(manager.activeCount).toBe(0);
  });
});
