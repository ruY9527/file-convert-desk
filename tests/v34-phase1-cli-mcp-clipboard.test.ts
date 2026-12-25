import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import { runCli, dynamicTargetFormats as cliFormats } from '../src/cli';
import { dynamicTargetFormats as apiFormats, handleApiRequest } from '../src/main/local-api';
import { MCP_TOOLS, callMcpTool, handleMcpRequest } from '../src/main/mcp-server';
import { saveProjects } from '../src/main/project-store';
import { savePreset } from '../src/main/preset-store';
import {
  captureClipboard, cleanupClipboardTempDir, ClipboardReader, getClipboardTempDir, sniffClipboardFormat
} from '../src/main/clipboard-service';

// pdfjs-dist 在 Jest CJS 沙箱下无法用原生 import() 加载；此处验证全链路编排，压缩算法由 v2.3 测试覆盖
jest.mock('../src/converter/pdf-compressor', () => ({
  compressPdf: jest.fn(async ({ outputPath }: { outputPath: string }) => {
    require('fs').writeFileSync(outputPath, '%PDF-1.4\n% mocked');
    return { outputPath, originalSize: 100, compressedSize: 80, savedPercent: 20, keptOriginal: false };
  })
}));

describe('v3.4 阶段 1：CLI / 本地 API / MCP 全链路对齐', () => {
  let tmp: string;
  let userData: string;
  let allowed: string;
  let outside: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v34p1-'));
    userData = path.join(tmp, 'userData');
    allowed = path.join(tmp, 'allowed');
    outside = path.join(tmp, 'outside');
    fs.mkdirSync(userData, { recursive: true });
    fs.mkdirSync(allowed, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
  });

  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const run = (args: string[]) => runCli(args, { userDataDir: userData, stderr: () => {} });

  async function makePdf(filePath: string, lines: string[] = ['Hello PDF']): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PDFDocument, StandardFonts } = require('pdf-lib') as typeof import('pdf-lib');
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const text of lines) {
      const page = doc.addPage([300, 200]);
      page.drawText(text, { x: 20, y: 160, size: 14, font });
    }
    fs.writeFileSync(filePath, await doc.save());
  }

  test('CLI 与本地 API 动态格式表一致且覆盖 v3.1 扩展格式', async () => {
    const cli = cliFormats();
    const api = apiFormats();
    expect(cli).toEqual(api);
    expect(cli.length).toBeGreaterThanOrEqual(19);
    for (const ext of ['srt', 'vtt', 'yaml', 'xml', 'tsv', 'opml', 'png', 'jpg', 'webp', 'bmp']) {
      expect(cli).toContain(ext);
    }
    const res = await run(['formats', '--json']);
    expect(res.exitCode).toBe(0);
    const payload = JSON.parse(res.stdout);
    expect(payload.outputFormats).toEqual(cli);
    expect(payload.inputFormats).toHaveLength(28);
    for (const ext of ['svg', 'odt', 'ods', 'odp', 'ics', 'vcf']) {
      expect(payload.inputFormats).toContain(ext);
    }
    expect(payload.capabilityTable).toBeDefined();
  });

  test('本地 API 支持扩展目标格式与 GET /api/v1/formats', async () => {
    const input = path.join(allowed, 'sample.md');
    fs.writeFileSync(input, '# 标题\n正文');
    const submitted: string[] = [];
    const fakeReq = (method: string, url: string, body?: unknown) => {
      const stream = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
      return Object.assign(stream, {
        method, url, headers: { authorization: 'Bearer test-token' }
      }) as never;
    };
    const responses: { status: number; body: string }[] = [];
    const fakeRes = {
      writeHead: (status: number) => { current.status = status; },
      end: (body: string) => { current.body = body; responses.push({ ...current }); }
    } as never;
    let current = { status: 0, body: '' };

    await handleApiRequest(fakeReq('GET', '/api/v1/formats'), fakeRes, {
      token: 'test-token', version: '3.4.0', submit: () => 'job-1', getJob: () => null
    });
    expect(responses[0].status).toBe(200);
    expect(JSON.parse(responses[0].body).outputFormats).toContain('yaml');

    await handleApiRequest(fakeReq('POST', '/api/v1/convert', { inputPath: input, targetFormat: 'yaml' }), fakeRes, {
      token: 'test-token', version: '3.4.0', submit: p => { submitted.push(p); return 'job-2'; }, getJob: () => null
    });
    expect(responses[1].status).toBe(202);
    expect(submitted).toEqual([input]);
  });

  test('fcd stats / diff / project list / project run 可用', async () => {
    const left = path.join(allowed, 'a.md');
    const right = path.join(allowed, 'b.md');
    fs.writeFileSync(left, '# 标题\n第一行\n共同内容');
    fs.writeFileSync(right, '# 标题\n第二行\n共同内容');

    expect((await run(['stats', left, '--json'])).exitCode).toBe(0);
    const diff = await run(['diff', left, right, '--json']);
    expect(diff.exitCode).toBe(0);
    const diffSummary = JSON.parse(diff.stdout).summary;
    expect(diffSummary.addedLines + diffSummary.removedLines + diffSummary.modifiedLines).toBeGreaterThan(0);

    savePreset(userData, { id: 'to-txt', name: '转 TXT', targetFormat: 'txt', options: {} });
    saveProjects(userData, [{
      id: 'proj-1', name: '我的文档项目', sources: [allowed], outputDir: path.join(allowed, 'out'),
      presetId: 'to-txt', incremental: true, fileFingerprints: {}
    }]);
    const list = await run(['project', 'list', '--json']);
    expect(list.exitCode).toBe(0);
    expect(JSON.parse(list.stdout).projects[0].name).toBe('我的文档项目');

    const build = await run(['project', 'run', '我的文档项目', '--json']);
    expect(build.exitCode).toBe(0);
    const payload = JSON.parse(build.stdout);
    expect(payload.summary.converted).toBe(2);
    expect(fs.existsSync(path.join(allowed, 'out', 'a.txt'))).toBe(true);
  });

  test('fcd pdf merge / split / compress / watermark 可用', async () => {
    const a = path.join(allowed, 'a.pdf');
    const b = path.join(allowed, 'b.pdf');
    await makePdf(a, ['Page A1', 'Page A2']);
    await makePdf(b, ['Page B1']);

    const merged = path.join(allowed, 'merged.pdf');
    expect((await run(['pdf', 'merge', a, b, '-o', merged, '--json'])).exitCode).toBe(0);
    expect(fs.existsSync(merged)).toBe(true);

    const splitDir = path.join(allowed, 'split');
    const split = await run(['pdf', 'split', merged, '--page-ranges', '1-2', '-o', splitDir, '--json']);
    expect(split.exitCode).toBe(0);
    expect(JSON.parse(split.stdout).outputs).toHaveLength(1);

    const compressed = path.join(allowed, 'compressed.pdf');
    expect((await run(['pdf', 'compress', merged, '-o', compressed, '--preset', 'light', '--json'])).exitCode).toBe(0);
    expect(fs.existsSync(compressed)).toBe(true);

    const watermarked = path.join(allowed, 'wm.pdf');
    expect((await run(['pdf', 'watermark', merged, '-o', watermarked, '--text', 'DRAFT', '--json'])).exitCode).toBe(0);
    expect(fs.existsSync(watermarked)).toBe(true);
  });

  test('MCP 工具数扩展至 12 个，merge_pdfs / compress_pdf / run_project 白名单内成功', async () => {
    expect(MCP_TOOLS).toHaveLength(17);
    expect(MCP_TOOLS.map(t => t.name)).toEqual(expect.arrayContaining(['merge_pdfs', 'compress_pdf', 'run_project']));
    const list = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, {
      userDataDir: userData, isEnabled: () => true, getAllowedDirs: () => [allowed]
    });
    expect((list?.result as { tools: unknown[] }).tools).toHaveLength(17);

    const a = path.join(allowed, 'a.pdf');
    const b = path.join(allowed, 'b.pdf');
    await makePdf(a);
    await makePdf(b);
    const deps = { userDataDir: userData, isEnabled: () => true, getAllowedDirs: () => [allowed] };

    const merged = await callMcpTool('merge_pdfs', {
      inputPaths: [a, b], outputPath: path.join(allowed, 'merged.pdf')
    }, deps) as { content: { text: string }[]; isError: boolean };
    expect(merged.isError).toBe(false);
    expect(JSON.parse(merged.content[0].text).count).toBe(2);

    const compressed = await callMcpTool('compress_pdf', {
      inputPath: path.join(allowed, 'merged.pdf'), outputPath: path.join(allowed, 'small.pdf'), preset: 'light'
    }, deps) as { content: { text: string }[]; isError: boolean };
    expect(compressed.isError).toBe(false);

    savePreset(userData, { id: 'to-txt', name: 'TXT', targetFormat: 'txt', options: {} });
    const md = path.join(allowed, 'doc.md');
    fs.writeFileSync(md, '# 文档\n内容');
    saveProjects(userData, [{
      id: 'p1', name: 'P1', sources: [allowed], outputDir: path.join(allowed, 'out'),
      presetId: 'to-txt', incremental: true, fileFingerprints: {}
    }]);
    const fakeConverter = {
      adapters: new Map(),
      convert: async (inputPath: string, opts: { outputDir?: string; targetFormat: string }) => ({
        success: true,
        outputPath: path.join(opts.outputDir || allowed, `${path.basename(inputPath, path.extname(inputPath))}.${opts.targetFormat}`)
      })
    } as unknown as import('../src/converter').FileConverter;
    const projectRes = await callMcpTool('run_project', { projectIdOrName: 'P1' }, { ...deps, converter: fakeConverter }) as { content: { text: string }[]; isError: boolean };
    expect(projectRes.isError).toBe(false);
    expect(JSON.parse(projectRes.content[0].text).summary.converted).toBeGreaterThanOrEqual(1);
  });

  test('MCP 新增工具严格拦截越界、.. 与项目混合越界源', async () => {
    const a = path.join(allowed, 'a.pdf');
    const evil = path.join(outside, 'evil.pdf');
    await makePdf(a);
    await makePdf(evil);
    const deps = { userDataDir: userData, isEnabled: () => true, getAllowedDirs: () => [allowed] };

    await expect(callMcpTool('merge_pdfs', {
      inputPaths: [a, evil], outputPath: path.join(allowed, 'out.pdf')
    }, deps)).rejects.toThrow('白名单');

    await expect(callMcpTool('compress_pdf', {
      inputPath: path.join(allowed, '..', 'outside', 'evil.pdf'), outputPath: path.join(allowed, 'x.pdf')
    }, deps)).rejects.toThrow('白名单');

    savePreset(userData, { id: 'to-txt', name: 'TXT', targetFormat: 'txt', options: {} });
    saveProjects(userData, [{
      id: 'p-evil', name: '混合源', sources: [allowed, outside], outputDir: path.join(allowed, 'out'),
      presetId: 'to-txt', incremental: true, fileFingerprints: {}
    }]);
    await expect(callMcpTool('run_project', { projectIdOrName: 'p-evil' }, deps))
      .rejects.toThrow('白名单');
    expect(fs.existsSync(path.join(allowed, 'out'))).toBe(false);
  });
});

describe('v3.4 阶段 1：剪贴板即贴即转格式嗅探与临时目录', () => {
  test('严格嗅探 JSON / XML / HTML / CSV / TSV / MD / YAML / TXT', () => {
    expect(sniffClipboardFormat('{"a": 1, "b": [2]}')).toBe('json');
    expect(sniffClipboardFormat('<?xml version="1.0"?><root><a>1</a></root>')).toBe('xml');
    expect(sniffClipboardFormat('plain', '<div><p>hello</p></div>')).toBe('html');
    expect(sniffClipboardFormat('a,b,c\n1,2,3\n4,5,6')).toBe('csv');
    expect(sniffClipboardFormat('a\tb\tc\n1\t2\t3')).toBe('tsv');
    expect(sniffClipboardFormat('# 标题\n\n- 项目一\n- 项目二')).toBe('md');
    expect(sniffClipboardFormat('title: Demo\nauthor: Alice\ncount: 3')).toBe('yaml');
    expect(sniffClipboardFormat('随便一段没有格式的文字\n第二行')).toBe('txt');
    expect(sniffClipboardFormat('  ')).toBe('txt');
  });

  test('截图优先导出 PNG，文本按嗅探格式落盘且临时目录可安全清理', async () => {
    const dir = getClipboardTempDir(987654);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const imageReader: ClipboardReader = {
      readImage: () => ({ isEmpty: () => false, toPNG: () => png }),
      readText: () => '{"ok": true}',
      readHTML: () => ''
    };
    const r1 = await captureClipboard(imageReader, { tempDir: dir, now: new Date('2026-12-24T10:20:30Z') });
    expect(r1?.ext).toBe('png');
    expect(r1?.name).toMatch(/^clipboard-\d{8}-\d{6}\.png$/);
    expect(fs.readFileSync(r1!.filePath)).toEqual(png);

    const textReader: ClipboardReader = {
      readImage: () => ({ isEmpty: () => true, toPNG: () => Buffer.alloc(0) }),
      readText: () => 'a,b,c\n1,2,3',
      readHTML: () => ''
    };
    const r2 = await captureClipboard(textReader, { tempDir: dir, now: new Date('2026-12-24T10:20:30Z') });
    expect(r2?.ext).toBe('csv');
    expect(fs.readFileSync(r2!.filePath, 'utf-8')).toBe('a,b,c\n1,2,3');

    cleanupClipboardTempDir(dir);
    expect(fs.existsSync(dir)).toBe(false);
    // 拒绝清理任意非本服务目录
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'not-fcd-'));
    cleanupClipboardTempDir(other);
    expect(fs.existsSync(other)).toBe(true);
    fs.rmSync(other, { recursive: true, force: true });
  });
});
