import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runCli } from '../src/cli/index';
import {
  MCP_TOOLS, callMcpTool, handleMcpRequest, McpToolDeps
} from '../src/main/mcp-server';
import { readPdfBookmarks } from '../src/converter/pdf-bookmarks';
import { getReleaseNote, RELEASE_NOTES } from '../src/renderer/config/release-notes';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PDFDocument, StandardFonts } = require('pdf-lib') as typeof import('pdf-lib');

const root = path.resolve(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf-8');

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v35p4-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function makePdf(filePath: string, pages: string[]): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([300, 200]);
    if (text) page.drawText(text, { x: 20, y: 150, size: 12, font });
  }
  fs.writeFileSync(filePath, await doc.save());
}

const cli = (argv: string[], userDataDir = path.join(tmp, 'userData')) =>
  runCli(argv, { userDataDir });

describe('v3.5 阶段 4：CLI 新增子命令', () => {
  test('fcd mail-merge 批量生成 MD 并支持 --zip 与 --json', async () => {
    const template = path.join(tmp, 'letter.md');
    fs.writeFileSync(template, '# 致 {{name}}\n\n部门：{{dept | default:"未分配"}}\n', 'utf-8');
    const data = path.join(tmp, 'data.csv');
    fs.writeFileSync(data, 'name,dept\n张三,研发\n李四,\n', 'utf-8');
    const outDir = path.join(tmp, 'out');

    const res = await cli([
      'mail-merge', template, '--data', data, '-t', 'md', '-o', outDir,
      '--name-template', '{{name}}-欢迎', '--json'
    ]);
    expect(res.exitCode).toBe(0);
    const payload = JSON.parse(res.stdout);
    expect(payload.generated).toBe(2);
    expect(payload.outputs.map((p: string) => path.basename(p))).toEqual(['张三-欢迎.md', '李四-欢迎.md']);
    expect(fs.readFileSync(path.join(outDir, '张三-欢迎.md'), 'utf-8')).toContain('致 张三');
    expect(fs.readFileSync(path.join(outDir, '李四-欢迎.md'), 'utf-8')).toContain('未分配');

    const zipOut = path.join(tmp, 'out-zip');
    const zipRes = await cli([
      'mail-merge', template, '--data', data, '-t', 'md', '-o', zipOut, '--zip', '--json'
    ]);
    expect(zipRes.exitCode).toBe(0);
    const zipPayload = JSON.parse(zipRes.stdout);
    expect(zipPayload.zipPath).toBeTruthy();
    expect(fs.existsSync(zipPayload.zipPath)).toBe(true);
    expect(fs.readFileSync(zipPayload.zipPath).subarray(0, 2).toString()).toBe('PK');

    const bad = await cli(['mail-merge', template, '--data', data, '-t', 'exe', '-o', outDir, '--json']);
    expect(bad.exitCode).toBe(1);
    expect(JSON.parse(bad.stdout).error).toContain('用法');
  });

  test('fcd search 支持关键词 / 正则 / 扩展名过滤 / 文本与 JSON 输出', async () => {
    const dir = path.join(tmp, 'docs');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.md'), 'line1\nneedle 42\n', 'utf-8');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'needle text', 'utf-8');

    const jsonRes = await cli(['search', dir, '--query', 'needle', '--ignore-case', '--json']);
    expect(jsonRes.exitCode).toBe(0);
    const payload = JSON.parse(jsonRes.stdout);
    expect(payload.totalHits).toBe(2);
    expect(payload.files.map((f: { filePath: string }) => path.basename(f.filePath)).sort()).toEqual(['a.md', 'b.txt']);

    const filtered = await cli(['search', dir, '--query', 'needle', '--ext', 'md', '--json']);
    expect(JSON.parse(filtered.stdout).totalHits).toBe(1);

    const regex = await cli(['search', dir, '--query', 'needle\\s+\\d+', '--regex', '--json']);
    expect(JSON.parse(regex.stdout).totalHits).toBe(1);

    const text = await cli(['search', dir, '--query', 'text']);
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain('b.txt');
    expect(text.stdout).toContain('共命中');

    const danger = await cli(['search', dir, '--query', '(a+)+', '--regex', '--json']);
    expect(danger.exitCode).toBe(1);
    expect(JSON.parse(danger.stdout).error).toContain('嵌套量词');

    const missing = await cli(['search', dir]);
    expect(missing.exitCode).toBe(1);
    expect(missing.stdout).toContain('用法');
  });

  test('fcd pdf merge --auto-bookmarks 与 fcd pdf normalize', async () => {
    const a = path.join(tmp, '第一章.pdf');
    const b = path.join(tmp, '第二章.pdf');
    await makePdf(a, ['page one']);
    await makePdf(b, ['page two-a', 'page two-b']);
    const merged = path.join(tmp, 'merged.pdf');
    const mergeRes = await cli(['pdf', 'merge', a, b, '-o', merged, '--auto-bookmarks', '--json']);
    expect(mergeRes.exitCode).toBe(0);
    expect(JSON.parse(mergeRes.stdout).autoBookmarks).toBe(true);
    const bookmarkDoc = await readPdfBookmarks(merged);
    expect(bookmarkDoc.bookmarks.map(item => item.title)).toEqual(['第一章', '第二章']);
    expect(bookmarkDoc.bookmarks.map(item => item.page)).toEqual([1, 2]);

    const input = path.join(tmp, 'input.pdf');
    await makePdf(input, ['normalize me']);
    const outCrop = path.join(tmp, 'cropped.pdf');
    const cropRes = await cli(['pdf', 'normalize', input, '-o', outCrop, '--crop', '10,10,10,10', '--json']);
    expect(cropRes.exitCode).toBe(0);
    const cropPayload = JSON.parse(cropRes.stdout);
    expect(cropPayload.targetSize).toBeNull();
    const cropDoc = await PDFDocument.load(fs.readFileSync(outCrop));
    const cropBox = cropDoc.getPage(0).getCropBox();
    expect(cropBox.width).toBeCloseTo(300 - 2 * (10 * 72 / 25.4), 1);
    expect(cropBox.height).toBeCloseTo(200 - 2 * (10 * 72 / 25.4), 1);

    const outA4 = path.join(tmp, 'a4.pdf');
    const sizeRes = await cli([
      'pdf', 'normalize', input, '-o', outA4, '--size', 'A4', '--crop', '5,5,5,5', '--json'
    ]);
    expect(sizeRes.exitCode).toBe(0);
    const a4Doc = await PDFDocument.load(fs.readFileSync(outA4));
    const { width, height } = a4Doc.getPage(0).getSize();
    expect(width).toBeCloseTo(595.28, 1);
    expect(height).toBeCloseTo(841.89, 1);

    const badSize = await cli(['pdf', 'normalize', input, '-o', outA4, '--size', 'Tabloid', '--json']);
    expect(badSize.exitCode).toBe(1);
    expect(JSON.parse(badSize.stdout).error).toContain('不支持的纸张尺寸');
    const badCrop = await cli(['pdf', 'normalize', input, '-o', outA4, '--crop', '1,2,3', '--json']);
    expect(badCrop.exitCode).toBe(1);
    expect(JSON.parse(badCrop.stdout).error).toContain('--crop');
  });
});

describe('v3.5 阶段 4：MCP 扩展至 12 个原子工具并严格白名单校验', () => {
  const allowedToolNames = [
    'convert_document', 'get_document_stats', 'extract_pdf_pages',
    'redact_text', 'diff_documents', 'list_presets', 'list_supported_formats',
    'merge_pdfs', 'compress_pdf', 'run_project', 'search_documents', 'mail_merge',
    'inspect_pdf_form', 'extract_pdf_forms_to_table', 'merge_tables',
    'extract_pdf_annotations', 'apply_bates_numbering'
  ];

  test('工具清单包含 search_documents / mail_merge，默认版本 3.5.0', async () => {
    expect(MCP_TOOLS).toHaveLength(17);
    expect(MCP_TOOLS.map(tool => tool.name)).toEqual(allowedToolNames);
    const searchSchema = MCP_TOOLS.find(tool => tool.name === 'search_documents')!;
    expect(searchSchema.inputSchema.required).toEqual(['targetPath', 'query']);
    expect(searchSchema.inputSchema.properties).toHaveProperty('isRegex');
    expect(searchSchema.inputSchema.properties).toHaveProperty('extensions');
    expect(searchSchema.inputSchema.properties).toHaveProperty('maxHits');
    const mailSchema = MCP_TOOLS.find(tool => tool.name === 'mail_merge')!;
    expect(mailSchema.inputSchema.required).toEqual(['templatePath', 'dataPath', 'targetFormat', 'outputDir']);
    expect(mailSchema.inputSchema.properties).toHaveProperty('nameTemplate');
    expect(mailSchema.inputSchema.properties).toHaveProperty('maxRows');

    const deps: McpToolDeps = {
      userDataDir: path.join(tmp, 'mcp-user'),
      isEnabled: () => true,
      getAllowedDirs: () => [path.join(tmp, 'allowed')]
    };
    const init = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, deps);
    expect((init?.result as { serverInfo: { version: string } }).serverInfo.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test('search_documents / mail_merge 白名单内成功，越界路径与空白名单一律拒绝', async () => {
    const allowed = path.join(tmp, 'allowed');
    const outside = path.join(tmp, 'outside');
    fs.mkdirSync(allowed, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(allowed, 'note.md'), '# 标题\n\n离线检索 needle 命中\n', 'utf-8');
    fs.writeFileSync(path.join(allowed, 'template.md'), '你好 {{name}}\n', 'utf-8');
    fs.writeFileSync(path.join(allowed, 'rows.csv'), 'name\nAda\nBob\n', 'utf-8');
    fs.writeFileSync(path.join(outside, 'secret.md'), 'needle secret', 'utf-8');
    const deps: McpToolDeps = {
      userDataDir: path.join(tmp, 'mcp-user2'),
      isEnabled: () => true,
      getAllowedDirs: () => [allowed]
    };

    const searchRes = await callMcpTool('search_documents', {
      targetPath: allowed, query: 'needle', ignoreCase: true, maxHits: 10
    }, deps) as { isError: boolean; content: { text: string }[] };
    expect(searchRes.isError).toBe(false);
    const searchPayload = JSON.parse(searchRes.content[0].text);
    expect(searchPayload.totalHits).toBe(1);
    expect(searchPayload.files[0].hits[0].location).toBe('L3');

    await expect(callMcpTool('search_documents', {
      targetPath: path.join(outside, 'secret.md'), query: 'needle'
    }, deps)).rejects.toThrow(/白名单/);
    await expect(callMcpTool('search_documents', {
      targetPath: allowed, query: '(a+)+', isRegex: true
    }, deps)).rejects.toThrow(/嵌套量词/);

    const outputDir = path.join(allowed, 'mail-out');
    const mailRes = await callMcpTool('mail_merge', {
      templatePath: path.join(allowed, 'template.md'),
      dataPath: path.join(allowed, 'rows.csv'),
      targetFormat: 'md',
      outputDir,
      nameTemplate: '{{name}}'
    }, deps) as { isError: boolean; content: { text: string }[] };
    expect(mailRes.isError).toBe(false);
    const mailPayload = JSON.parse(mailRes.content[0].text);
    expect(mailPayload.generated).toBe(2);
    expect(mailPayload.outputs.map((p: string) => path.basename(p))).toEqual(['Ada.md', 'Bob.md']);
    expect(fs.readFileSync(path.join(outputDir, 'Ada.md'), 'utf-8')).toContain('你好 Ada');

    await expect(callMcpTool('mail_merge', {
      templatePath: path.join(outside, 'secret.md'),
      dataPath: path.join(allowed, 'rows.csv'),
      targetFormat: 'md', outputDir
    }, deps)).rejects.toThrow(/白名单/);
    await expect(callMcpTool('mail_merge', {
      templatePath: path.join(allowed, 'template.md'),
      dataPath: path.join(outside, 'secret.md'),
      targetFormat: 'md', outputDir
    }, deps)).rejects.toThrow(/白名单/);
    await expect(callMcpTool('mail_merge', {
      templatePath: path.join(allowed, 'template.md'),
      dataPath: path.join(allowed, 'rows.csv'),
      targetFormat: 'md', outputDir: outside
    }, deps)).rejects.toThrow(/白名单/);
    await expect(callMcpTool('mail_merge', {
      templatePath: path.join(allowed, 'template.md'),
      dataPath: path.join(allowed, 'rows.csv'),
      targetFormat: 'exe', outputDir
    }, deps)).rejects.toThrow(/targetFormat/);

    const emptyDeps: McpToolDeps = {
      userDataDir: path.join(tmp, 'mcp-user3'),
      isEnabled: () => true,
      getAllowedDirs: () => []
    };
    await expect(callMcpTool('search_documents', { targetPath: allowed, query: 'x' }, emptyDeps))
      .rejects.toThrow(/白名单目录为空/);
    await expect(callMcpTool('mail_merge', {
      templatePath: path.join(allowed, 'template.md'),
      dataPath: path.join(allowed, 'rows.csv'),
      targetFormat: 'md', outputDir
    }, emptyDeps)).rejects.toThrow(/白名单目录为空/);

    // 默认关闭（enabled: false）时即使调用新工具也拒绝
    const disabledDeps: McpToolDeps = { ...deps, isEnabled: () => false };
    const disabled = await handleMcpRequest({
      jsonrpc: '2.0', id: 9, method: 'tools/call',
      params: { name: 'search_documents', arguments: { targetPath: allowed, query: 'needle' } }
    }, disabledDeps);
    expect(disabled?.result).toMatchObject({ isError: true });
    expect(JSON.stringify(disabled?.result)).toContain('未启用');
  });
});

describe('v3.5 阶段 4：App.tsx 结构拆分与发布文档对齐', () => {
  test('App.tsx 瘦身并拆出 AppModals / MainContent（纯结构拆分）', () => {
    const app = read('src/renderer/App.tsx');
    const modals = read('src/renderer/components/AppModals.tsx');
    const main = read('src/renderer/components/MainContent.tsx');
    expect(fs.existsSync(path.join(root, 'src/renderer/components/AppModals.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/renderer/components/MainContent.tsx'))).toBe(true);
    expect(app.split('\n').length).toBeLessThan(750);
    expect(app).toContain('<MainContent');
    expect(app).toContain('<AppModals');
    expect(app).not.toContain('<PasswordModal');
    expect(app).not.toContain('renderConvertPage');
    expect(modals).toContain('PasswordModal');
    expect(modals).toContain('HelpModal');
    expect(modals).toContain('TaskCenterDrawer');
    expect(modals).toContain('CommandPalette');
    expect(modals).toContain('DuplicateConfirmModal');
    expect(main).toContain("activeNav === 'pdf-toolbox'");
    expect(main).toContain("activeNav === 'doc-tools'");
    expect(main).toContain("activeNav === 'history'");
    expect(main).toContain("activeNav === 'automation'");
    expect(main).toContain("activeNav === 'settings'");
    expect(main).toContain('renderConvertPage');
    expect(main).toContain('renderSettingsPage');
  });

  test('版本号 / 更新日志 / README / 官网 / 离线手册 / 四语言全部对齐 3.5.0', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.dependencies).not.toHaveProperty('axios');
    expect(pkg.dependencies).not.toHaveProperty('puppeteer');
    expect(pkg.dependencies).not.toHaveProperty('sharp');
    expect(read('src/renderer/config/release-notes.ts')).toContain("version: '3.5.0'");
    const note = getReleaseNote('3.5.0');
    expect(note).toBeDefined();
    expect(note!.highlights.length).toBeGreaterThanOrEqual(4);
    expect(RELEASE_NOTES[0].version).toBe(pkg.version);
    expect(read('CHANGELOG.md')).toContain('## v3.5.0');
    expect(read('README.md')).toContain('v3.5');
    const site = read('website/src/config/site.ts');
    expect(site).toMatch(/v\d+\.\d+ · 完全离线/);
    expect(site).toMatch(/v\d+\.\d+ · Fully Offline/);
    const docs = read('src/renderer/config/offline-docs.ts');
    for (const needle of [
      'fcd mail-merge', 'fcd search', '--auto-bookmarks', 'pdf normalize',
      '12 个原子工具', 'Dry-Run', 'search_documents', 'mail_merge'
    ]) {
      expect(docs).toContain(needle);
    }
    expect(read('src/main/mcp-server.ts')).toContain('v3.5 阶段 4');
  });
});

