import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import { FileConverter, detectFormat, getOutputPath } from '../src/converter';
import { parseCsv, buildCsv, SpreadsheetConverter } from '../src/converter/spreadsheet-converter';
import { PPTXConverter } from '../src/converter/pptx-converter';
import { EpubConverter } from '../src/converter/epub-converter';
import { extractTablesFromMarkdown, extractTablesFromHtml } from '../src/converter/table-extract';

let workDir: string;

beforeAll(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v2-formats-'));
});

afterAll(() => {
  fs.rmSync(workDir, { recursive: true, force: true });
});

describe('格式检测与能力表', () => {
  test('识别所有 v2.0 新格式', () => {
    expect(detectFormat('a.xlsx')).toBe('xlsx');
    expect(detectFormat('a.csv')).toBe('csv');
    expect(detectFormat('a.pptx')).toBe('pptx');
    expect(detectFormat('a.epub')).toBe('epub');
    expect(detectFormat('a.md')).toBe('md');
  });

  test('策略注册表提供动态能力表，且不含源格式自身', () => {
    const converter = new FileConverter();
    const table = converter.getCapabilityTable();
    expect(table.xlsx).toContain('pdf');
    expect(table.xlsx).toContain('csv');
    expect(table.xlsx).not.toContain('xlsx');
    expect(table.pptx).toContain('docx');
    expect(table.epub).toContain('md');
    expect(table.md).toContain('epub');
    expect(table.md).toContain('xlsx');
    expect(converter.getInputFormats()).toEqual(expect.arrayContaining(['xlsx', 'csv', 'pptx', 'epub']));
    expect(converter.getOutputFormats()).toEqual(expect.arrayContaining(['epub', 'xlsx', 'csv']));
  });
});

describe('CSV / XLSX 表格转换', () => {
  test('CSV 解析与生成：引号、逗号、换行转义', () => {
    const rows = [['姓名', '备注'], ['张三', 'a,b'], ['李四', 'line1\nline2']];
    const csv = buildCsv(rows);
    expect(parseCsv(csv)).toEqual(rows);
  });

  test('CSV 中文 GBK 编码读取不乱码', async () => {
    const iconv = require('iconv-lite');
    const file = path.join(workDir, '中文.csv');
    fs.writeFileSync(file, iconv.encode('姓名,城市\r\n张三,北京\r\n', 'gbk'));
    const result = await new FileConverter().convert(file, { targetFormat: 'md', outputDir: workDir });
    expect(result.success).toBe(true);
    expect(fs.readFileSync(result.outputPath!, 'utf-8')).toContain('张三');
    expect(fs.readFileSync(result.outputPath!, 'utf-8')).toContain('北京');
  });

  test('CSV → Markdown / HTML / TXT / DOCX / XLSX 全链路', async () => {
    const file = path.join(workDir, 'sales.csv');
    fs.writeFileSync(file, '品类,一季度,二季度\r\n图书,100,120\r\n文具,80,95\r\n', 'utf-8');
    const converter = new FileConverter();

    const toMd = await converter.convert(file, { targetFormat: 'md', outputDir: workDir });
    expect(toMd.success).toBe(true);
    expect(fs.readFileSync(toMd.outputPath!, 'utf-8')).toContain('| 品类 | 一季度 | 二季度 |');

    const toHtml = await converter.convert(file, { targetFormat: 'html', outputDir: workDir });
    expect(toHtml.success).toBe(true);
    expect(fs.readFileSync(toHtml.outputPath!, 'utf-8')).toContain('<table>');

    const toTxt = await converter.convert(file, { targetFormat: 'txt', outputDir: workDir });
    expect(toTxt.success).toBe(true);
    expect(fs.readFileSync(toTxt.outputPath!, 'utf-8')).toContain('图书\t100\t120');

    const toDocx = await converter.convert(file, { targetFormat: 'docx', outputDir: workDir });
    expect(toDocx.success).toBe(true);
    expect(fs.statSync(toDocx.outputPath!).size).toBeGreaterThan(0);

    const toXlsx = await converter.convert(file, { targetFormat: 'xlsx', outputDir: workDir });
    expect(toXlsx.success).toBe(true);
    const sheets = await new SpreadsheetConverter().readSheets(toXlsx.outputPath!);
    expect(sheets[0].rows[1]).toEqual(['图书', '100', '120']);
  });

  test('多 Sheet XLSX → Markdown 分节输出', async () => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['A', 'B'], ['1', '2']]), '第一页');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['C', 'D'], ['3', '4']]), '第二页');
    const file = path.join(workDir, 'multi.xlsx');
    fs.writeFileSync(file, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);

    const result = await new FileConverter().convert(file, { targetFormat: 'md', outputDir: workDir });
    const md = fs.readFileSync(result.outputPath!, 'utf-8');
    expect(md).toContain('## 第一页');
    expect(md).toContain('## 第二页');
  });

  test('宽表格转 PDF 默认建议横向，并保留 @page landscape', async () => {
    const file = path.join(workDir, 'wide.csv');
    const header = Array.from({ length: 10 }, (_, i) => `列${i + 1}`).join(',');
    const row = Array.from({ length: 10 }, (_, i) => `值${i + 1}`).join(',');
    fs.writeFileSync(file, `${header}\r\n${row}\r\n`, 'utf-8');

    let usedOptions: any;
    const converter = new FileConverter(async (_html, options) => {
      usedOptions = options;
      return Buffer.from('%PDF-1.4\n%%EOF');
    });
    const result = await converter.convert(file, { targetFormat: 'pdf', outputDir: workDir });
    expect(result.success).toBe(true);
    expect(usedOptions.pageOrientation).toBe('landscape');
    expect(fs.readFileSync(result.outputPath!).subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('Markdown/HTML 表格提取与 → CSV/XLSX 输出', async () => {
    const md = path.join(workDir, 'table.md');
    fs.writeFileSync(md, '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n', 'utf-8');
    expect(extractTablesFromMarkdown(fs.readFileSync(md, 'utf-8'))[0]).toEqual([
      ['A', 'B'], ['1', '2'], ['3', '4']
    ]);
    expect(extractTablesFromHtml('<table><tr><th>A</th></tr><tr><td>1</td></tr></table>')).toEqual([
      [['A'], ['1']]
    ]);

    const converter = new FileConverter();
    const toCsv = await converter.convert(md, { targetFormat: 'csv', outputDir: workDir });
    expect(fs.readFileSync(toCsv.outputPath!, 'utf-8')).toContain('A,B');
    const toXlsx = await converter.convert(md, { targetFormat: 'xlsx', outputDir: workDir });
    expect(toXlsx.success).toBe(true);
  });
});

/** 构造一个最小合法 PPTX：slide2 排在 slide1 之前，用于验证按 presentation.xml 顺序读取 */
async function createTestPptx(filePath: string): Promise<void> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('ppt/presentation.xml', `<?xml version="1.0"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId2"/>
    <p:sldId id="257" r:id="rId1"/>
  </p:sldIdLst>
</p:presentation>`);
  zip.file('ppt/_rels/presentation.xml.rels', `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide10.xml"/>
</Relationships>`);
  zip.file('ppt/slides/slide1.xml', `<?xml version="1.0"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>第一页标题</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>正文要点</a:t></a:r></a:p></p:txBody></p:sp>
  </p:spTree></p:cSld>
</p:sld>`);
  zip.file('ppt/slides/_rels/slide1.xml.rels', `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
</Relationships>`);
  zip.file('ppt/notesSlides/notesSlide1.xml', `<?xml version="1.0"?>
<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>演讲者备注</a:t></a:r></a:p></p:txBody></p:sp>
  </p:spTree></p:cSld>
</p:notes>`);
  zip.file('ppt/slides/slide10.xml', `<?xml version="1.0"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>第二页标题</a:t></a:r></a:p></p:txBody></p:sp>
    <p:graphicFrame><a:graphic><a:graphicData><p:tbl>
      <a:tr><a:tc><a:txBody><a:p><a:r><a:t>列A</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>列B</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
    </p:tbl></a:graphicData></a:graphic></p:graphicFrame>
  </p:spTree></p:cSld>
</p:sld>`);

  fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
}

describe('PPTX 转换', () => {
  test('按 presentation.xml + .rels 顺序提取标题、正文、表格与备注', async () => {
    const file = path.join(workDir, 'deck.pptx');
    await createTestPptx(file);
    const slides = await new PPTXConverter().readSlides(file);
    expect(slides).toHaveLength(2);
    expect(slides[0].title).toBe('第二页标题'); // slide10 在 presentation 顺序中排第一
    expect(slides[0].tables[0][0]).toEqual(['列A', '列B']);
    expect(slides[1].title).toBe('第一页标题');
    expect(slides[1].paragraphs).toContain('正文要点');
    expect(slides[1].notes).toContain('演讲者备注');

    const result = await new FileConverter().convert(file, { targetFormat: 'md', outputDir: workDir });
    const md = fs.readFileSync(result.outputPath!, 'utf-8');
    expect(md.indexOf('第二页标题')).toBeLessThan(md.indexOf('第一页标题'));
    expect(md).toContain('> 备注：演讲者备注');
  });
});

describe('EPUB 转换', () => {
  test('生成 EPUB3 合法结构：mimetype 首条目 STORE + container/opf/nav/分章', async () => {
    const html = '<h1>第一章</h1><p>内容一</p><h1>第二章</h1><p>内容二</p>';
    const buf = await new EpubConverter().generate(html, {
      targetFormat: 'epub',
      epubMeta: { title: '我的书', author: '作者甲', language: 'zh' }
    });
    const zip = await JSZip.loadAsync(buf);
    const entries = Object.keys(zip.files);
    expect(entries[0]).toBe('mimetype');
    // 校验 ZIP 本地文件头中 mimetype 的压缩方法为 0（STORE 无压缩）
    expect(buf.subarray(0, 4).toString('hex')).toBe('504b0304');
    expect(buf.readUInt16LE(8)).toBe(0);
    expect(await zip.file('mimetype')!.async('string')).toBe('application/epub+zip');
    expect(zip.file('META-INF/container.xml')).toBeTruthy();
    expect(zip.file('OEBPS/content.opf')).toBeTruthy();
    expect(zip.file('OEBPS/nav.xhtml')).toBeTruthy();
    expect(zip.file('OEBPS/chapter-1.xhtml')).toBeTruthy();
    expect(zip.file('OEBPS/chapter-2.xhtml')).toBeTruthy();

    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('<dc:title>我的书</dc:title>');
    expect(opf).toContain('<dc:creator>作者甲</dc:creator>');
    expect(opf.indexOf('chapter-1.xhtml')).toBeLessThan(opf.indexOf('chapter-2.xhtml'));

    const nav = await zip.file('OEBPS/nav.xhtml')!.async('string');
    expect(nav).toContain('第一章');
    expect(nav).toContain('第二章');
  });

  test('按 spine 顺序读取章节并清洗脚本', async () => {
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    zip.file('OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0">
      <metadata/><manifest>
        <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
        <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
      </manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`);
    zip.file('OEBPS/ch1.xhtml', '<html><body><h1>序章</h1><script>alert(1)</script><p>正文一</p></body></html>');
    zip.file('OEBPS/ch2.xhtml', '<html><body><h1>尾声</h1><p onclick="evil()">正文二</p></body></html>');
    const file = path.join(workDir, 'book.epub');
    fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));

    const html = await new EpubConverter().readHtml(file);
    expect(html.indexOf('序章')).toBeLessThan(html.indexOf('尾声'));
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onclick');
    expect(html).toContain('正文一');
    expect(html).toContain('正文二');

    const result = await new FileConverter().convert(file, { targetFormat: 'txt', outputDir: workDir });
    expect(result.success).toBe(true);
    expect(fs.readFileSync(result.outputPath!, 'utf-8')).toContain('正文二');
  });
});

describe('新格式输出路径', () => {
  test('结果扩展名与目标格式一致且防覆盖', () => {
    const src = path.join(workDir, 'data.csv');
    expect(getOutputPath(src, { targetFormat: 'xlsx' }, () => false)).toBe(path.join(workDir, 'data.xlsx'));
    expect(getOutputPath(src, { targetFormat: 'xlsx' }, (t) => path.basename(t) === 'data.xlsx'))
      .toBe(path.join(workDir, 'data (1).xlsx'));
  });
});
