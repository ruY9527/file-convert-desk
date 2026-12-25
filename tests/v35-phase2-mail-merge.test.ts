import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  analyzeMailMerge, assertInsideDir, buildMailMergeReport, extractTemplateFields,
  loadMailMergeData, previewMailMergeRow, renderMailMergeText, runMailMerge, sanitizeFileName
} from '../src/converter/mail-merge';
import {
  applyReplacementsToParagraphXml, escapeXmlText, extractParagraphTexts, paragraphRunsText, replaceInDocxXml
} from '../src/converter/docx-runs';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const JSZip = require('jszip') as typeof import('jszip');

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v35p2-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function makeDocx(filePath: string, paragraphs: string[][]): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Document, Packer, Paragraph, TextRun } = require('docx') as typeof import('docx');
  const doc = new Document({
    sections: [{
      children: paragraphs.map(runs => new Paragraph({
        children: runs.map(text => new TextRun(text))
      }))
    }]
  });
  fs.writeFileSync(filePath, await Packer.toBuffer(doc));
}

async function readDocxText(filePath: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mammoth = require('mammoth') as typeof import('mammoth');
  return (await mammoth.extractRawText({ buffer: fs.readFileSync(filePath) })).value;
}

async function documentXml(filePath: string): Promise<string> {
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  return zip.file('word/document.xml')!.async('string');
}

function writeCsv(filePath: string, rows: string[][]): void {
  const escape = (cell: string) => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  fs.writeFileSync(filePath, rows.map(row => row.map(escape).join(',')).join('\n'), 'utf-8');
}

describe('v3.5 阶段 2：模板语法与安全转义', () => {
  test('仅替换 {{field}} / default 语法，表达式与原型链字段绝不求值', () => {
    const values = { 姓名: '张三', 部门: '', note: '<b>&"x"</b>' };
    expect(renderMailMergeText('你好 {{姓名}}，{{部门 | default:"未分配"}}', values))
      .toBe('你好 张三，未分配');
    expect(renderMailMergeText('{{ 姓名 }} / {{缺失 | default:"空"}} / {{缺失}}', values))
      .toBe('张三 / 空 / ');
    expect(renderMailMergeText('原始 {{missing}} / {{unknown}}', values, { escape: 'none' })).toBe('原始  / ');
    expect(renderMailMergeText('<p>{{note}}</p>', values, { escape: 'html' }))
      .toBe('<p>&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;</p>');
    expect(renderMailMergeText('<x>{{note}}</x>', values, { escape: 'xml' }))
      .toBe('<x>&lt;b&gt;&amp;"x"&lt;/b&gt;</x>');
    // 表达式不匹配占位符正则，原样保留，绝不执行
    expect(renderMailMergeText('{{1+2}} {{a.b()}} {{constructor}} {{__proto__}}', values))
      .toBe('{{1+2}} {{a.b()}}  ');
    expect(renderMailMergeText('{{name | default:"a\\"b"}}', {})).toBe('a"b');
    expect(extractTemplateFields('{{a}} {{b | default:"x"}} {{a}} {{1+2}}')).toEqual(['a', 'b']);
  });

  test('字段匹配报告与文件名/目录安全校验', () => {
    expect(buildMailMergeReport(['姓名', '部门', '缺失'], ['姓名', '部门', '备注'])).toEqual({
      templateFields: ['姓名', '部门', '缺失'],
      dataColumns: ['姓名', '部门', '备注'],
      matched: ['姓名', '部门'],
      missingInData: ['缺失'],
      unusedColumns: ['备注']
    });
    expect(sanitizeFileName('../../etc/passwd')).not.toContain('/');
    expect(sanitizeFileName('..\\..\\win')).not.toContain('\\');
    expect(sanitizeFileName('a\u0000b\nc:d*e?f"g<h>i|j')).toBe('abc-d-e-f-g-h-i-j');
    expect(sanitizeFileName('...')).toBe('row');
    expect(sanitizeFileName('   ')).toBe('row');
    expect(sanitizeFileName('a'.repeat(200))).toHaveLength(100);

    const out = path.join(tmp, 'out');
    expect(assertInsideDir(out, path.join(out, 'ok.pdf'))).toBe(path.resolve(out, 'ok.pdf'));
    expect(() => assertInsideDir(out, path.join(out, '..', 'evil.pdf'))).toThrow(/越出目标目录/);
    expect(() => assertInsideDir(out, out)).toThrow(/越出目标目录/);
    expect(() => assertInsideDir(out, `${out}-evil/a.pdf`)).toThrow(/越出目标目录/);
  });

  test('DOCX 跨 <w:t> run 段落替换：写回首个 run、清空碎片、保留其余文本与实体转义', () => {
    const paragraph = '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>姓名：</w:t></w:r>'
      + '<w:r><w:t>{{</w:t></w:r><w:r><w:t>姓名</w:t></w:r><w:r><w:t>}}</w:t></w:r>'
      + '<w:r><w:t>，END</w:t></w:r></w:p>';
    expect(paragraphRunsText(paragraph)).toBe('姓名：{{姓名}}，END');
    const res = replaceInDocxXml(paragraph, text => {
      const start = text.indexOf('{{姓名}}');
      return start < 0 ? [] : [{ start, end: start + '{{姓名}}'.length, value: 'A&B<C>' }];
    });
    expect(res.applied).toBe(1);
    expect(res.xml).toContain('<w:b/>');
    expect(res.xml).not.toContain('{{');
    expect(res.xml).toContain('A&amp;B&lt;C&gt;');
    expect(paragraphRunsText(res.xml)).toBe('姓名：A&B<C>，END');
    // 碎片 run 已清空，值落在原首 run 中（保留首个 run 的 rPr 位置）
    expect(res.xml).toContain('<w:t>姓名：</w:t>');
    // 同一 run 内多个替换互不覆盖
    const single = '<w:p><w:r><w:t>A {{x}} B {{y}} C</w:t></w:r></w:p>';
    const multi = applyReplacementsToParagraphXml(single, [
      { start: 2, end: 7, value: 'XXXX' },
      { start: 10, end: 15, value: 'Y' }
    ]);
    expect(multi.applied).toBe(2);
    expect(paragraphRunsText(multi.xml)).toBe('A XXXX B Y C');
    expect(escapeXmlText('a&b<c>')).toBe('a&amp;b&lt;c&gt;');
  });
});

describe('v3.5 阶段 2：数据源解析与合并执行', () => {
  test('loadMailMergeData 解析 CSV（引号/空行）/ JSON / XLSX（指定工作表）与行范围', async () => {
    const csv = path.join(tmp, 'data.csv');
    fs.writeFileSync(csv, '\uFEFF姓名,部门,备注\n张三,研发,"含,逗号"\n\n李四,市场,\n王五,财务,ok\n', 'utf-8');
    const csvTable = await loadMailMergeData(csv);
    expect(csvTable.columns).toEqual(['姓名', '部门', '备注']);
    expect(csvTable.rows).toEqual([
      { 姓名: '张三', 部门: '研发', 备注: '含,逗号' },
      { 姓名: '李四', 部门: '市场', 备注: '' },
      { 姓名: '王五', 部门: '财务', 备注: 'ok' }
    ]);
    const ranged = await loadMailMergeData(csv, { rowRange: '2-3' });
    expect(ranged.rows.map(r => r.姓名)).toEqual(['李四', '王五']);
    expect(ranged.totalRows).toBe(2);
    await expect(loadMailMergeData(csv, { rowRange: '5' })).rejects.toThrow(/超出 1-3/);
    await expect(loadMailMergeData(csv, { rowRange: 'abc' })).rejects.toThrow(/无法识别的行范围/);

    const json = path.join(tmp, 'data.json');
    fs.writeFileSync(json, JSON.stringify([
      { 姓名: '甲', 分数: 95, 标签: ['a', 'b'] },
      { 姓名: '乙', 分数: 88, 备注: null }
    ]), 'utf-8');
    const jsonTable = await loadMailMergeData(json);
    expect(jsonTable.columns).toEqual(['姓名', '分数', '标签', '备注']);
    expect(jsonTable.rows[0]).toEqual({ 姓名: '甲', 分数: '95', 标签: '["a","b"]', 备注: '' });

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const XLSX = require('xlsx') as typeof import('xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['姓名', '城市'], ['赵六', '成都']]), 'SheetA');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['姓名', '城市'], ['钱七', '杭州']]), 'SheetB');
    const xlsx = path.join(tmp, 'data.xlsx');
    XLSX.writeFile(wb, xlsx);
    expect((await loadMailMergeData(xlsx)).rows).toEqual([{ 姓名: '赵六', 城市: '成都' }]);
    expect((await loadMailMergeData(xlsx, { sheetName: 'SheetB' })).rows).toEqual([{ 姓名: '钱七', 城市: '杭州' }]);
    await expect(loadMailMergeData(xlsx, { sheetName: 'Nope' })).rejects.toThrow(/找不到工作表/);
    await expect(loadMailMergeData(path.join(tmp, 'x.txt'))).rejects.toThrow(/找不到数据文件/);
  });

  test('DOCX 模板跨 run 占位符按行替换并保留段落原文与样式', async () => {
    const template = path.join(tmp, 'tpl.docx');
    await makeDocx(template, [
      ['姓名：', '{{', '姓名', '}}'],
      ['部门 {{部门 | default:"未分配"}}，{{备注}}']
    ]);
    const data = path.join(tmp, 'data.csv');
    writeCsv(data, [['姓名', '部门', '备注'], ['张三', '研发', 'A&B'], ['李四', '', '#2']]);
    const outDir = path.join(tmp, 'out');
    const result = await runMailMerge({ templatePath: template, dataPath: data, targetFormat: 'docx', outputDir: outDir, nameTemplate: '{{姓名}}-report' });
    expect(result.generated).toBe(2);
    expect(result.outputs.map(p => path.basename(p))).toEqual(['张三-report.docx', '李四-report.docx']);
    const firstText = await readDocxText(result.outputs[0]);
    expect(firstText).toContain('姓名：张三');
    expect(firstText).toContain('部门 研发，A&B');
    const firstXml = await documentXml(result.outputs[0]);
    expect(firstXml).not.toContain('{{');
    expect(firstXml).toContain('A&amp;B');
    const secondText = await readDocxText(result.outputs[1]);
    expect(secondText).toContain('部门 未分配，#2');
  });

  test('MD/HTML 模板批量生成：实体转义、缺失字段拦截、命名清洗、ZIP 与进度', async () => {
    const template = path.join(tmp, 'letter.md');
    fs.writeFileSync(template, '# 致 {{姓名}}\n\n部门：{{部门 | default:"未分配"}}\n\n{{备注}}', 'utf-8');
    const data = path.join(tmp, 'data.csv');
    writeCsv(data, [
      ['姓名', '部门', '备注', '未使用列'],
      ['张三', '研发', '<script>alert(1)</script>'],
      ['../李四', '', '普通备注'],
      ['王五', '财务', 'ok']
    ]);
    const outDir = path.join(tmp, 'out');

    const progress: { current: number; total: number; percent: number }[] = [];
    const mdRun = await runMailMerge({
      templatePath: template, dataPath: data, targetFormat: 'md', outputDir: outDir,
      nameTemplate: '{{姓名}}-{{部门 | default:"无"}}',
      onProgress: info => progress.push(info)
    });
    expect(mdRun.generated).toBe(3);
    expect(mdRun.report.missingInData).toEqual([]);
    expect(mdRun.report.unusedColumns).toEqual(['未使用列']);
    expect(progress).toEqual([
      { current: 1, total: 3, percent: 33 },
      { current: 2, total: 3, percent: 67 },
      { current: 3, total: 3, percent: 100 }
    ]);
    const names = mdRun.outputs.map(p => path.basename(p));
    expect(names[0]).toBe('张三-研发.md');
    expect(names[1]).toBe('-李四-无.md');
    expect(names[1]).not.toContain('/');
    expect(names[1]).not.toContain('..');
    expect(names[2]).toBe('王五-财务.md');
    for (const output of mdRun.outputs) {
      expect(path.resolve(path.dirname(output))).toBe(path.resolve(outDir));
    }
    expect(fs.readFileSync(mdRun.outputs[0], 'utf-8')).toContain('<script>alert(1)</script>');

    const htmlDocx = await runMailMerge({
      templatePath: template, dataPath: data, targetFormat: 'html', outputDir: outDir,
      nameTemplate: '{{姓名}}-html'
    });
    const htmlOut = htmlDocx.outputs.find(p => p.includes('张三'))!;
    const html = fs.readFileSync(htmlOut, 'utf-8');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('研发');
    const htmlDefaultOut = htmlDocx.outputs.find(p => p.includes('李四'))!;
    expect(fs.readFileSync(htmlDefaultOut, 'utf-8')).toContain('未分配');

    // DOCX 输出为合法 ZIP 且可提取文本
    const docxRun = await runMailMerge({
      templatePath: template, dataPath: data, targetFormat: 'docx', outputDir: outDir, nameTemplate: 'docx-{{index}}'
    });
    expect(fs.readFileSync(docxRun.outputs[0]).subarray(0, 2).toString()).toBe('PK');
    expect(await readDocxText(docxRun.outputs[0])).toContain('张三');

    // ZIP 打包：仅返回 zip，内部文件完整
    const zipRun = await runMailMerge({
      templatePath: template, dataPath: data, targetFormat: 'md', outputDir: outDir,
      nameTemplate: 'zip-{{index}}', packAsZip: true
    });
    expect(zipRun.zipPath).toBeTruthy();
    expect(zipRun.outputs).toEqual([zipRun.zipPath]);
    const zip = await JSZip.loadAsync(fs.readFileSync(zipRun.zipPath!));
    expect(Object.keys(zip.files).sort()).toEqual(['zip-1.md', 'zip-2.md', 'zip-3.md']);
    expect(await zip.file('zip-1.md')!.async('string')).toContain('张三');

    // 缺失字段校验：生成抛错、分析返回缺失列表
    const missingTpl = path.join(tmp, 'missing.html');
    fs.writeFileSync(missingTpl, '<p>{{姓名}} {{不存在}}</p>', 'utf-8');
    await expect(runMailMerge({ templatePath: missingTpl, dataPath: data, targetFormat: 'html', outputDir: outDir }))
      .rejects.toThrow(/缺少模板字段|数据表中缺失：不存在/);
    const analyzed = await analyzeMailMerge({ templatePath: missingTpl, dataPath: data });
    expect(analyzed.report.missingInData).toEqual(['不存在']);
    await expect(previewMailMergeRow({ templatePath: missingTpl, dataPath: data, rowIndex: 1 }))
      .rejects.toThrow(/不存在/);
  });

  test('HTML 模板、行范围、maxRows 截断、取消与同名递增', async () => {
    const htmlTpl = path.join(tmp, 'tpl.html');
    fs.writeFileSync(htmlTpl, '<p>Hello {{姓名}} - {{部门 | default:"N/A"}}</p>', 'utf-8');
    const data = path.join(tmp, 'rows.csv');
    writeCsv(data, [['姓名', '部门'], ['A', 'X'], ['B', 'Y'], ['C', 'Z']]);
    const outDir = path.join(tmp, 'out');

    const ranged = await runMailMerge({
      templatePath: htmlTpl, dataPath: data, targetFormat: 'html', outputDir: outDir,
      rowRange: '2-3', nameTemplate: 'row-{{index}}'
    });
    expect(ranged.outputs.map(p => path.basename(p))).toEqual(['row-1.html', 'row-2.html']);
    expect(fs.readFileSync(ranged.outputs[0], 'utf-8')).toContain('Hello B - Y');
    expect(fs.readFileSync(ranged.outputs[1], 'utf-8')).toContain('Hello C - Z');

    const truncated = await runMailMerge({
      templatePath: htmlTpl, dataPath: data, targetFormat: 'html', outputDir: outDir,
      maxRows: 2, nameTemplate: 'max-{{index}}'
    });
    expect(truncated.truncated).toBe(true);
    expect(truncated.totalRows).toBe(2);
    expect(truncated.generated).toBe(2);

    const cancelledRun = await runMailMerge({
      templatePath: htmlTpl, dataPath: data, targetFormat: 'html', outputDir: outDir,
      nameTemplate: 'cancel-{{index}}',
      onProgress: info => { if (info.current === 1) cancelFlag = true; },
      isCancelled: () => cancelFlag
    });
    expect(cancelledRun.cancelled).toBe(true);
    expect(cancelledRun.generated).toBe(1);

    // 同名不覆盖：已有文件自动递增
    const collisionDir = path.join(tmp, 'collide');
    fs.mkdirSync(collisionDir, { recursive: true });
    fs.writeFileSync(path.join(collisionDir, 'same.html'), 'old');
    const collided = await runMailMerge({
      templatePath: htmlTpl, dataPath: data, targetFormat: 'html', outputDir: collisionDir,
      rowRange: '1', nameTemplate: 'same'
    });
    expect(path.basename(collided.outputs[0])).toBe('same-2.html');
    expect(fs.readFileSync(path.join(collisionDir, 'same.html'), 'utf-8')).toBe('old');

    // 实时预览
    const preview = await previewMailMergeRow({
      templatePath: htmlTpl, dataPath: data, rowIndex: 2, nameTemplate: 'p-{{姓名}}'
    });
    expect(preview.fileName).toBe('p-B');
    expect(preview.preview).toContain('Hello B - Y');
    expect(preview.report.matched).toEqual(['姓名', '部门']);
  });

  test('PDF 生成依赖渲染器：无渲染器明确报错，注入渲染器后输出 PDF', async () => {
    const mdTpl = path.join(tmp, 'pdf.md');
    fs.writeFileSync(mdTpl, '# {{姓名}}\n\n部门 {{部门}}', 'utf-8');
    const data = path.join(tmp, 'pdf.json');
    fs.writeFileSync(data, JSON.stringify([{ 姓名: '张三', 部门: '研发' }]), 'utf-8');
    const outDir = path.join(tmp, 'out');
    await expect(runMailMerge({ templatePath: mdTpl, dataPath: data, targetFormat: 'pdf', outputDir: outDir }))
      .rejects.toThrow(/静默导出 PDF/);
    let captured = '';
    const res = await runMailMerge({
      templatePath: mdTpl, dataPath: data, targetFormat: 'pdf', outputDir: outDir,
      nameTemplate: '{{姓名}}-pdf',
      htmlToPdf: async html => { captured = html; return Buffer.from('%PDF-1.4 fake'); }
    });
    expect(path.basename(res.outputs[0])).toBe('张三-pdf.pdf');
    expect(captured).toContain('张三');
    expect(fs.readFileSync(res.outputs[0]).subarray(0, 8).toString()).toBe('%PDF-1.4');
  });

  test('DOCX 模板转 HTML 通过真实转换链路输出且内容正确', async () => {
    const template = path.join(tmp, 'tpl2.docx');
    await makeDocx(template, [['Hello {{姓名}} from DOCX template']]);
    const data = path.join(tmp, 'd.csv');
    writeCsv(data, [['姓名'], ['World']]);
    const outDir = path.join(tmp, 'out');
    const res = await runMailMerge({ templatePath: template, dataPath: data, targetFormat: 'html', outputDir: outDir });
    expect(res.outputs).toHaveLength(1);
    const html = fs.readFileSync(res.outputs[0], 'utf-8');
    expect(html).toContain('Hello World from DOCX template');
  });

  test('UI 接入模板批量生成标签与进度/取消通道', () => {
    const root = path.resolve(__dirname, '..');
    const docTools = fs.readFileSync(path.join(root, 'src/renderer/components/DocToolsView.tsx'), 'utf-8');
    expect(docTools).toContain('MailMergeView');
    expect(docTools).toContain("key: 'mailmerge'");
    const view = fs.readFileSync(path.join(root, 'src/renderer/components/MailMergeView.tsx'), 'utf-8');
    expect(view).toContain('onMailMergeProgress');
    expect(view).toContain('mailMergeCancel');
    expect(view).toContain('mailMergePreview');
    expect(view).toContain('mailMergeRun');
    const registry = fs.readFileSync(path.join(root, 'src/renderer/components/command-registry.ts'), 'utf-8');
    expect(registry).toContain("tab: 'mailmerge'");
    const preload = fs.readFileSync(path.join(root, 'src/main/preload.ts'), 'utf-8');
    expect(preload).toContain("'mail-merge-run'");
    expect(preload).toContain("'mail-merge-cancel'");
  });
});

let cancelFlag = false;
beforeEach(() => { cancelFlag = false; });
