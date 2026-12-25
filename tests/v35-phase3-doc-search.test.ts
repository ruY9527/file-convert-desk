import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  assertSafeRegex, buildSearchRegex, dryRunDocReplace, exportSearchCsv, exportSearchMarkdown,
  MAX_REGEX_LENGTH, replaceDocumentsInCopy, searchDocuments, validateRegexSafety, writeSearchExport
} from '../src/converter/doc-search';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const JSZip = require('jszip') as typeof import('jszip');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PDFDocument, StandardFonts } = require('pdf-lib') as typeof import('pdf-lib');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Document, Packer, Paragraph, TextRun } = require('docx') as typeof import('docx');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const XLSX = require('xlsx') as typeof import('xlsx');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mammoth = require('mammoth') as typeof import('mammoth');

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v35p3-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function makePdf(filePath: string, pages: string[]): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([420, 280]);
    if (text) page.drawText(text, { x: 20, y: 200, size: 12, font });
  }
  fs.writeFileSync(filePath, await doc.save());
}

async function makeDocx(filePath: string, paragraphs: string[][]): Promise<void> {
  const doc = new Document({
    sections: [{
      children: paragraphs.map(runs => new Paragraph({
        children: runs.map(text => new TextRun(text))
      }))
    }]
  });
  fs.writeFileSync(filePath, await Packer.toBuffer(doc));
}

function makeXlsx(filePath: string, sheetName: string, rows: (string | number)[][]): void {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  fs.writeFileSync(filePath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

async function makePptx(filePath: string, slides: string[]): Promise<void> {
  const zip = new JSZip();
  slides.forEach((text, index) => {
    zip.file(`ppt/slides/slide${index + 1}.xml`,
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:txBody>`
      + `<a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
  });
  fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
}

async function makeEpub(filePath: string, chapters: string[]): Promise<void> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  chapters.forEach((text, index) => {
    zip.file(`OEBPS/chapter${index + 1}.xhtml`, `<?xml version="1.0"?><html><body><p>${text}</p></body></html>`);
  });
  fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
}

async function readDocxText(filePath: string): Promise<string> {
  return (await mammoth.extractRawText({ buffer: fs.readFileSync(filePath) })).value;
}

async function makeMixedFolder(dir: string): Promise<void> {
  fs.mkdirSync(path.join(dir, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'line one\nneedle here\nlast line', 'utf-8');
  fs.writeFileSync(path.join(dir, 'nested', 'guide.md'), '# Guide\n\nNeedle and needle\n', 'utf-8');
  fs.writeFileSync(path.join(dir, 'page.html'),
    '<html><body><div>visible needle</div><script>var needle = 1;</script></body></html>', 'utf-8');
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ text: 'needle in json' }, null, 2), 'utf-8');
  fs.writeFileSync(path.join(dir, 'config.yaml'), 'title: needle yaml\n', 'utf-8');
  fs.writeFileSync(path.join(dir, 'table.csv'), 'name,note\na,needle csv\n', 'utf-8');
  await makeDocx(path.join(dir, 'letter.docx'), [['Dear ', 'nee', 'dle'], ['Second paragraph needle']]);
  makeXlsx(path.join(dir, 'sheet.xlsx'), 'Sheet1', [['name', 'comment'], ['row', 'needle cell']]);
  await makePptx(path.join(dir, 'slides.pptx'), ['Slide needle one', 'nothing']);
  await makeEpub(path.join(dir, 'book.epub'), ['Chapter needle']);
  await makePdf(path.join(dir, 'paper.pdf'), ['first page', 'second needle page']);
  fs.writeFileSync(path.join(dir, 'ignore.bin'), 'needle binary');
}

describe('v3.5 阶段 3：正则安全守卫与匹配构建', () => {
  test('限制正则长度并拦截嵌套量词（防 ReDoS）', () => {
    expect(MAX_REGEX_LENGTH).toBe(256);
    expect(validateRegexSafety('a'.repeat(257))).toEqual({
      safe: false, reason: expect.stringContaining('256')
    });
    expect(validateRegexSafety('(a+)+')).toEqual({
      safe: false, reason: expect.stringContaining('嵌套量词')
    });
    expect(validateRegexSafety('(a*)*')).toMatchObject({ safe: false });
    expect(validateRegexSafety('([a-z]+){2,}')).toMatchObject({ safe: false });
    expect(validateRegexSafety('(a+)+$')).toMatchObject({ safe: false });

    for (const safe of ['(ab)+', '(?:ab)+', 'a{2,3}', '[+*?]', 'a+b*', '\\d{4}-\\d{2}', '(a|b)+', 'foo.*bar']) {
      expect(validateRegexSafety(safe)).toEqual({ safe: true });
    }
    expect(() => assertSafeRegex('(a+)+')).toThrow(/嵌套量词/);
    expect(() => assertSafeRegex('')).toThrow(/不能为空/);
    expect(() => buildSearchRegex({ query: '[', isRegex: true })).toThrow(/正则表达式语法错误/);
    expect(() => buildSearchRegex({ query: '   ' })).toThrow(/不能为空/);
  });

  test('字面量/忽略大小写/全词/正则模式构建正确', () => {
    const literal = buildSearchRegex({ query: 'a.b' });
    expect(literal.flags).toContain('g');
    expect(literal.test('axb')).toBe(false);
    expect(literal.test('a.b')).toBe(true);

    const ci = buildSearchRegex({ query: 'needle', ignoreCase: true });
    expect(ci.test('NEEDLE')).toBe(true);

    const word = buildSearchRegex({ query: 'cat', wholeWord: true });
    expect(word.test('cat')).toBe(true);
    expect(word.test('concatenate')).toBe(false);
    word.lastIndex = 0;
    expect(word.test('a cat!')).toBe(true);

    const regex = buildSearchRegex({ query: 'needle\\s+\\d+', isRegex: true, ignoreCase: true });
    expect(regex.test('NEEDLE 42')).toBe(true);
  });
});

describe('v3.5 阶段 3：混合格式离线全文检索', () => {
  test('扫描混合格式文件夹并定位上下文（PDF/DOCX/XLSX/PPTX/EPUB/MD/HTML/TXT/CSV/JSON/YAML）', async () => {
    const dir = path.join(tmp, 'docs');
    await makeMixedFolder(dir);

    const result = await searchDocuments({ inputPaths: [dir], query: 'needle', ignoreCase: true });
    expect(result.cancelled).toBe(false);
    const byName = (name: string) => result.files.find(file => path.basename(file.filePath) === name);

    const txt = byName('notes.txt')!;
    expect(txt.format).toBe('txt');
    expect(txt.hits).toHaveLength(1);
    expect(txt.hits[0].location).toBe('L2');
    expect(txt.hits[0].snippet).toContain('needle');
    expect(txt.hits[0].matchStart).toBe(txt.hits[0].snippet.indexOf('needle'));
    expect(txt.hits[0].matchLength).toBe('needle'.length);

    const md = byName('guide.md')!;
    expect(md.hits.map(hit => hit.location)).toEqual(['L3', 'L3']);
    expect(md.hits[1].matchStart).toBeGreaterThan(md.hits[0].matchStart);

    // HTML 只在可见文本中检索，不应命中标签名/脚本内容
    const html = byName('page.html')!;
    expect(html.hits).toHaveLength(1);
    expect(html.hits[0].snippet).toContain('visible needle');

    expect(byName('data.json')!.hits[0].location).toBe('L2');
    expect(byName('config.yaml')!.hits[0].location).toBe('L1');
    expect(byName('table.csv')!.hits[0].location).toBe('L2');

    const docx = byName('letter.docx')!;
    expect(docx.hits.map(hit => hit.location)).toEqual(['段落 1', '段落 2']);
    expect(docx.hits[0].snippet).toContain('needle');

    const xlsx = byName('sheet.xlsx')!;
    expect(xlsx.hits).toHaveLength(1);
    expect(xlsx.hits[0].location).toBe('Sheet1:B2');
    expect(xlsx.hits[0].snippet).toContain('needle cell');

    const pptx = byName('slides.pptx')!;
    expect(pptx.hits[0].location).toBe('第 1 页幻灯片');

    const epub = byName('book.epub')!;
    expect(epub.hits[0].location).toBe('章节 1');

    const pdf = byName('paper.pdf')!;
    expect(pdf.hits).toHaveLength(1);
    expect(pdf.hits[0].location).toBe('第 2 页');
    expect(pdf.hits[0].snippet).toContain('needle');

    expect(byName('ignore.bin')).toBeUndefined();
    expect(result.hitFiles).toBe(11);
    expect(result.totalHits).toBe(13);
    expect(result.totalFiles).toBe(11);
  });

  test('扩展名过滤、大小写、全词、正则与每文件命中上限', async () => {
    const dir = path.join(tmp, 'filter');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.md'), 'needle needle needle\nNEEDLE concatenate', 'utf-8');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'needle here', 'utf-8');
    await makeDocx(path.join(dir, 'c.docx'), [['needle', ' needle']]);

    const onlyMd = await searchDocuments({ inputPaths: [dir], query: 'needle', extensions: ['md'], ignoreCase: true });
    expect(onlyMd.files.map(file => path.basename(file.filePath))).toEqual(['a.md']);
    expect(onlyMd.totalHits).toBe(4);

    const limited = await searchDocuments({
      inputPaths: [dir], query: 'needle', extensions: ['.md'], maxHitsPerFile: 2
    });
    expect(limited.files[0].hits).toHaveLength(2);
    expect(limited.files[0].truncated).toBe(true);

    const caseSensitive = await searchDocuments({
      inputPaths: [dir], query: 'NEEDLE', extensions: ['md'], ignoreCase: false
    });
    expect(caseSensitive.totalHits).toBe(1);

    const whole = await searchDocuments({
      inputPaths: [dir], query: 'needle', extensions: ['md'], ignoreCase: false, wholeWord: true
    });
    expect(whole.totalHits).toBe(3);

    const regex = await searchDocuments({
      inputPaths: [dir], query: 'n[eE]{2}dle', isRegex: true, extensions: ['txt']
    });
    expect(regex.totalHits).toBe(1);

    const skipped = await searchDocuments({
      inputPaths: [path.join(dir, 'missing.txt')], query: 'x'
    });
    expect(skipped.files).toHaveLength(0);
    expect(skipped.skipped[0].reason).toContain('不存在');
  });

  test('支持中途取消与导出 CSV / Markdown 报告', async () => {
    const dir = path.join(tmp, 'cancel');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'one.txt'), 'needle', 'utf-8');
    fs.writeFileSync(path.join(dir, 'two.txt'), 'needle', 'utf-8');
    let checks = 0;
    const cancelled = await searchDocuments({
      inputPaths: [dir], query: 'needle',
      isCancelled: () => { checks += 1; return checks >= 2; }
    });
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.searchedFiles).toBeLessThan(2);

    const dir2 = path.join(tmp, 'export');
    fs.mkdirSync(dir2);
    fs.writeFileSync(path.join(dir2, 'quote.txt'), 'say "needle", ok', 'utf-8');
    const result = await searchDocuments({ inputPaths: [dir2], query: 'needle' });
    const csv = exportSearchCsv(result);
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
    expect(csv).toContain('文件路径,格式,位置,命中摘要');
    expect(csv).toContain('quote.txt');
    expect(csv).toContain('say ""needle"", ok');

    const md = exportSearchMarkdown(result);
    expect(md).toContain('# 跨格式全文检索报告');
    expect(md).toContain('| 文件 | 格式 | 位置 | 命中摘要 |');
    expect(md).toContain('quote.txt');

    const outPath = path.join(tmp, 'report.csv');
    const written = writeSearchExport(csv, outPath);
    expect(written).toBe(outPath);
    expect(fs.readFileSync(written, 'utf-8')).toContain('quote.txt');
    const written2 = writeSearchExport(csv, outPath);
    expect(written2).not.toBe(outPath);
    expect(path.basename(written2)).toBe('report (1).csv');
  });
});

describe('v3.5 阶段 3：Dry-Run Diff 与独立副本目录安全替换', () => {
  test('Dry-Run 对文本与跨 run DOCX 生成 Diff，PDF 标记为不支持无损写回', async () => {
    const dir = path.join(tmp, 'dry');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'alpha needle beta\nsecond line\n', 'utf-8');
    await makeDocx(path.join(dir, 'b.docx'), [['Dear ', 'nee', 'dle', ' and needle'], ['Keep style']]);
    await makePdf(path.join(dir, 'c.pdf'), ['needle pdf']);
    fs.writeFileSync(path.join(dir, 'd.md'), 'no match here', 'utf-8');

    const items = await dryRunDocReplace({
      inputPaths: [dir], query: 'needle', replacement: 'REPLACED'
    });
    const byName = (name: string) => items.find(item => path.basename(item.filePath) === name);
    expect(byName('a.txt')).toMatchObject({ supported: true, matchCount: 1 });
    expect(byName('a.txt')!.previewDiff).toContain('- alpha needle beta');
    expect(byName('a.txt')!.previewDiff).toContain('+ alpha REPLACED beta');
    expect(byName('b.docx')).toMatchObject({ supported: true, matchCount: 2 });
    expect(byName('b.docx')!.previewDiff).toContain('REPLACED');
    expect(byName('c.pdf')).toMatchObject({ supported: false, matchCount: 1, previewDiff: '' });
    expect(byName('d.md')).toBeUndefined();

    // 确认 Dry-Run 未修改任何源文件
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf-8')).toContain('needle');
  });

  test('替换强制输出到独立副本目录，保留相对结构且源文件不变', async () => {
    const dir = path.join(tmp, 'source');
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'alpha needle beta', 'utf-8');
    fs.writeFileSync(path.join(dir, 'html.html'), '<p>needle</p>', 'utf-8');
    fs.writeFileSync(path.join(dir, 'sub', 'keep.txt'), 'no match', 'utf-8');
    await makeDocx(path.join(dir, 'b.docx'), [['Dear ', 'nee', 'dle', '!']]);
    await makePdf(path.join(dir, 'c.pdf'), ['needle pdf']);

    // 与源目录相同或嵌套一律拒绝
    await expect(replaceDocumentsInCopy({
      inputPaths: [dir], query: 'needle', replacement: 'x', outputDir: dir
    })).rejects.toThrow(/不能与源目录相同|独立/);
    await expect(replaceDocumentsInCopy({
      inputPaths: [dir], query: 'needle', replacement: 'x', outputDir: path.join(dir, 'copy')
    })).rejects.toThrow(/不能与源目录相同|独立/);
    await expect(replaceDocumentsInCopy({
      inputPaths: [dir], query: 'needle', replacement: 'x', outputDir: tmp
    })).rejects.toThrow(/嵌套|内部/);

    const copyDir = path.join(tmp, 'copy');
    const result = await replaceDocumentsInCopy({
      inputPaths: [dir], query: 'needle', replacement: '<b>$&</b>', outputDir: copyDir
    });

    // 源文件保持原样
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf-8')).toBe('alpha needle beta');
    expect(fs.readFileSync(path.join(dir, 'html.html'), 'utf-8')).toBe('<p>needle</p>');

    // 副本结构保留并写入替换结果
    expect(fs.readFileSync(path.join(copyDir, 'a.txt'), 'utf-8')).toBe('alpha <b>$&</b> beta');
    expect(fs.readFileSync(path.join(copyDir, 'html.html'), 'utf-8')).toBe('<p>&lt;b&gt;$&amp;&lt;/b&gt;</p>');
    expect(fs.readFileSync(path.join(copyDir, 'sub', 'keep.txt'), 'utf-8')).toBe('no match');
    expect(fs.existsSync(path.join(copyDir, 'c.pdf'))).toBe(true);

    const docxText = await readDocxText(path.join(copyDir, 'b.docx'));
    expect(docxText).toContain('Dear <b>$&</b>!');
    expect(result.replacedFiles.map(item => path.basename(item.outputPath)).sort()).toEqual(['a.txt', 'b.docx', 'html.html']);
    expect(result.replacedFiles.find(item => path.basename(item.outputPath) === 'a.txt')!.matchCount).toBe(1);
    expect(result.replacedFiles.find(item => path.basename(item.outputPath) === 'b.docx')!.matchCount).toBe(1);
    expect(result.unsupportedFiles).toHaveLength(1);
    expect(path.basename(result.unsupportedFiles[0].outputPath)).toBe('c.pdf');
    expect(result.totalReplacements).toBe(3);
    expect(result.copiedFiles).toBe(5);
    expect(result.cancelled).toBe(false);

    // 再次写入同一副本目录时不覆盖旧文件，自动递增
    const second = await replaceDocumentsInCopy({
      inputPaths: [dir], query: 'needle', replacement: 'x', outputDir: copyDir
    });
    expect(fs.readFileSync(path.join(copyDir, 'a.txt'), 'utf-8')).toBe('alpha <b>$&</b> beta');
    expect(second.replacedFiles.find(item => path.basename(item.outputPath).startsWith('a'))).toBeTruthy();

    // 单文件输入禁止写回源文件所在目录
    await expect(replaceDocumentsInCopy({
      inputPaths: [path.join(dir, 'a.txt')], query: 'needle', replacement: 'x', outputDir: dir
    })).rejects.toThrow(/不能与源文件所在目录相同/);
  });

  test('替换支持正则捕获前推与中途取消', async () => {
    const dir = path.join(tmp, 'regex');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'ID-123 and ID-456', 'utf-8');
    const copyDir = path.join(tmp, 'regex-copy');
    const dry = await dryRunDocReplace({
      inputPaths: [dir], query: 'ID-(\\d+)', isRegex: true, replacement: 'NO-{n}'
    });
    expect(dry[0].matchCount).toBe(2);
    expect(dry[0].previewDiff).toContain('+ NO-{n} and NO-{n}');

    let flag = false;
    const result = await replaceDocumentsInCopy({
      inputPaths: [dir], query: 'ID-(\\d+)', isRegex: true, replacement: 'NO',
      outputDir: copyDir, isCancelled: () => flag
    });
    // isCancelled 首次在循环开头检查为 false，处理一个文件后结束
    expect(result.totalReplacements).toBe(2);
    flag = true;
    const dir2 = path.join(tmp, 'regex2');
    fs.mkdirSync(dir2);
    fs.writeFileSync(path.join(dir2, 'b.txt'), 'ID-1 ID-2', 'utf-8');
    const cancelled = await replaceDocumentsInCopy({
      inputPaths: [dir2], query: 'ID', replacement: 'X',
      outputDir: path.join(tmp, 'regex2-copy'), isCancelled: () => true
    });
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.copiedFiles).toBe(0);
  });

  test('Dry-Run 拒绝不安全正则且不产生副作用', async () => {
    const dir = path.join(tmp, 'redos');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'aaaaaaaaaaaaaaaaaaaaaa!', 'utf-8');
    await expect(searchDocuments({ inputPaths: [dir], query: '(a+)+', isRegex: true }))
      .rejects.toThrow(/嵌套量词/);
    await expect(dryRunDocReplace({
      inputPaths: [dir], query: '(a+)+', isRegex: true, replacement: 'x'
    })).rejects.toThrow(/嵌套量词/);
    await expect(replaceDocumentsInCopy({
      inputPaths: [dir], query: '('.repeat(1) + 'a'.repeat(257), isRegex: true,
      replacement: 'x', outputDir: path.join(tmp, 'redos-copy')
    })).rejects.toThrow(/256/);
  });
});

describe('v3.5 阶段 3：UI 与 IPC 接入', () => {
  test('文档工具新增全文检索标签并接入 IPC / 命令面板', () => {
    const root = path.resolve(__dirname, '..');
    const view = fs.readFileSync(path.join(root, 'src/renderer/components/DocSearchView.tsx'), 'utf-8');
    expect(view).toContain('docSearchRun');
    expect(view).toContain('docReplaceDryRun');
    expect(view).toContain('docReplaceRun');
    expect(view).toContain('docSearchExport');
    expect(view).toContain('dryRun');

    const tools = fs.readFileSync(path.join(root, 'src/renderer/components/DocToolsView.tsx'), 'utf-8');
    expect(tools).toContain("'docsearch'");
    expect(tools).toContain('DocSearchView');
    expect(tools).toContain('docToolsTabDocSearch');

    const registry = fs.readFileSync(path.join(root, 'src/renderer/components/command-registry.ts'), 'utf-8');
    expect(registry).toContain("tab: 'docsearch'");
    expect(registry).toContain('docToolsTabDocSearch');

    const ipc = fs.readFileSync(path.join(root, 'src/main/ipc/convert-ipc.ts'), 'utf-8');
    for (const channel of ['doc-search', 'doc-search-export', 'doc-replace-dry-run', 'doc-replace-run']) {
      expect(ipc).toContain(`ipcMain.handle('${channel}'`);
    }
    const preload = fs.readFileSync(path.join(root, 'src/main/preload.ts'), 'utf-8');
    for (const api of ['docSearch:', 'docSearchExport:', 'docReplaceDryRun:', 'docReplaceRun:']) {
      expect(preload).toContain(api);
    }
    const app = fs.readFileSync(path.join(root, 'src/renderer/App.tsx'), 'utf-8');
    const mainContent = fs.readFileSync(path.join(root, 'src/renderer/components/MainContent.tsx'), 'utf-8');
    expect(app).toContain('setDocToolsTab={setDocToolsTab}');
    expect(mainContent).toContain('docToolsTab');
  });
});

