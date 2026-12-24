import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import {
  expandOdfRow, MAX_ODS_COLUMNS_PER_ROW, OdfConverter,
  parseOdpSlides, parseOdsSheets
} from '../src/converter/odf-converter';
import { parseXmlSafe } from '../src/converter/xml-safe';

const NS = `xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0"`;

const wrap = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body>${body}</office:body></office:document-content>`;

describe('v3.1 阶段 2：OpenDocument（ODT / ODS / ODP）', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v31p2-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  const makeOdf = async (name: string, contentXml: string): Promise<string> => {
    const zip = new JSZip();
    zip.file('mimetype', 'application/vnd.oasis.opendocument.text');
    zip.file('content.xml', contentXml);
    const out = path.join(tmp, name);
    fs.writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }));
    return out;
  };
  const asBuf = (value: Buffer | { kind: string }): Buffer => {
    expect(Buffer.isBuffer(value)).toBe(true);
    return value as Buffer;
  };

  const ODT = wrap(`<office:text>
    <text:h text:outline-level="1">项目总览</text:h>
    <text:p>第一段包含 <text:span>中文</text:span> 与<text:s text:c="2"/>空格。</text:p>
    <text:list><text:list-item><text:p>需求</text:p></text:list-item><text:list-item><text:p>设计</text:p></text:list-item></text:list>
    <table:table table:name="预算"><table:table-row>
      <table:table-cell><text:p>项目</text:p></table:table-cell>
      <table:table-cell><text:p>金额</text:p></table:table-cell>
    </table:table-row><table:table-row>
      <table:table-cell><text:p>服务器</text:p></table:table-cell>
      <table:table-cell office:value-type="float" office:value="1200"><text:p>1200</text:p></table:table-cell>
    </table:table-row></table:table>
  </office:text>`);

  const ODS = wrap(`<office:spreadsheet>
    <table:table table:name="销售"><table:table-row>
      <table:table-cell><text:p>月份</text:p></table:table-cell>
      <table:table-cell><text:p>销售额</text:p></table:table-cell>
    </table:table-row><table:table-row>
      <table:table-cell><text:p>一月</text:p></table:table-cell>
      <table:table-cell><text:p>9800</text:p></table:table-cell>
      <table:table-cell table:number-columns-repeated="1024"/>
    </table:table-row></table:table>
    <table:table table:name="库存"><table:table-row>
      <table:table-cell><text:p>商品</text:p></table:table-cell>
      <table:table-cell table:number-columns-repeated="3"><text:p>重复</text:p></table:table-cell>
    </table:table-row></table:table>
  </office:spreadsheet>`);

  const ODP = wrap(`<office:presentation>
    <draw:page draw:name="page1">
      <draw:frame presentation:class="title"><draw:text-box><text:p>季度汇报</text:p></draw:text-box></draw:frame>
      <draw:frame><draw:text-box><text:p>业绩稳步增长</text:p><text:p>下一季度目标</text:p></draw:text-box></draw:frame>
      <presentation:notes><draw:frame><draw:text-box><text:p>讲者备注：重点说明成本</text:p></draw:text-box></draw:frame></presentation:notes>
    </draw:page>
    <draw:page draw:name="page2">
      <draw:frame presentation:class="title"><draw:text-box><text:p>风险清单</text:p></draw:text-box></draw:frame>
    </draw:page>
  </office:presentation>`);

  test('安全 XML 解析剥离 DTD 与外部实体', () => {
    const evil = `<?xml version="1.0"?><!DOCTYPE root [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><root><a>&xxe;</a></root>`;
    const parsed = parseXmlSafe(evil);
    expect(parsed.root.a).toBe('&xxe;');
    expect(evil).toContain('SYSTEM');
  });

  test('ODT 标题 / 段落 / 列表 / 表格 → HTML / MD / TXT / DOCX / PDF', async () => {
    const file = await makeOdf('doc.odt', ODT);
    const converter = new OdfConverter();
    const html = asBuf(await converter.convert(file, 'odt', 'html', { targetFormat: 'html' } as any)).toString('utf-8');
    expect(html).toContain('<h1>项目总览</h1>');
    expect(html).toContain('第一段包含 中文 与  空格。');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li><p>需求</p></li>');
    expect(html).toContain('<li><p>设计</p></li>');
    expect(html).toContain('<table>');
    expect(html).toContain('1200');
    const md = asBuf(await converter.convert(file, 'odt', 'md', { targetFormat: 'md' } as any)).toString('utf-8');
    expect(md).toContain('# 项目总览');
    const txt = asBuf(await converter.convert(file, 'odt', 'txt', { targetFormat: 'txt' } as any)).toString('utf-8');
    expect(txt).toContain('项目总览');
    const docx = await converter.convert(file, 'odt', 'docx', { targetFormat: 'docx' } as any);
    expect(asBuf(docx).length).toBeGreaterThan(100);
    const pdf = await converter.convert(file, 'odt', 'pdf', { targetFormat: 'pdf' } as any);
    expect(!Buffer.isBuffer(pdf) && pdf.kind === 'pdf-html' && pdf.html).toContain('项目总览');
  });

  test('ODS 多工作表与超大重复空列保护（不 OOM，单行 <= 256 列）', async () => {
    const body = parseXmlSafe(ODS)['office:document-content']['office:body'];
    const sheets = parseOdsSheets(body);
    expect(sheets).toHaveLength(2);
    expect(sheets[0].name).toBe('销售');
    expect(sheets[0].rows).toHaveLength(2);
    // 行尾 1024 个空重复列必须被忽略
    expect(sheets[0].rows[1]).toEqual(['一月', '9800']);
    // 非空重复列按上限安全展开
    expect(sheets[1].rows[0]).toHaveLength(4);
    expect(sheets[1].rows[0][1]).toBe('重复');
    const repeatRow = { 'table:table-cell': [
      { 'text:p': 'A', '@_table:number-columns-repeated': '100000' },
      { '@_table:number-columns-repeated': '1024' }
    ] };
    expect(expandOdfRow(repeatRow)).toHaveLength(MAX_ODS_COLUMNS_PER_ROW);

    const file = await makeOdf('sheet.ods', ODS);
    const converter = new OdfConverter();
    const xlsx = await converter.convert(file, 'ods', 'xlsx', { targetFormat: 'xlsx' } as any);
    expect(asBuf(xlsx).length).toBeGreaterThan(100);
    const csv = asBuf(await converter.convert(file, 'ods', 'csv', { targetFormat: 'csv' } as any)).toString('utf-8');
    expect(csv).toContain('一月,9800');
    const md = asBuf(await converter.convert(file, 'ods', 'md', { targetFormat: 'md' } as any)).toString('utf-8');
    expect(md).toContain('## 库存');
    const html = asBuf(await converter.convert(file, 'ods', 'html', { targetFormat: 'html' } as any)).toString('utf-8');
    expect(html).toContain('一月');
    const pdf = await converter.convert(file, 'ods', 'pdf', { targetFormat: 'pdf' } as any);
    expect(!Buffer.isBuffer(pdf) && pdf.kind === 'pdf-html').toBe(true);
  });

  test('ODP 按页提取文本与备注 → MD / HTML / PDF / DOCX / TXT', async () => {
    const body = parseXmlSafe(ODP)['office:document-content']['office:body'];
    const slides = parseOdpSlides(body);
    expect(slides).toHaveLength(2);
    expect(slides[0].title).toBe('季度汇报');
    expect(slides[0].paragraphs).toEqual(['业绩稳步增长', '下一季度目标']);
    expect(slides[0].notes).toContain('重点说明成本');

    const file = await makeOdf('slides.odp', ODP);
    const converter = new OdfConverter();
    const md = asBuf(await converter.convert(file, 'odp', 'md', { targetFormat: 'md' } as any)).toString('utf-8');
    expect(md).toContain('第 1 页：季度汇报');
    expect(md).toContain('备注：讲者备注：重点说明成本');
    const html = asBuf(await converter.convert(file, 'odp', 'html', { targetFormat: 'html' } as any)).toString('utf-8');
    expect(html).toContain('风险清单');
    const docx = await converter.convert(file, 'odp', 'docx', { targetFormat: 'docx' } as any);
    expect(asBuf(docx).length).toBeGreaterThan(100);
    const pdf = await converter.convert(file, 'odp', 'pdf', { targetFormat: 'pdf' } as any);
    expect(!Buffer.isBuffer(pdf) && pdf.html).toContain('季度汇报');
  });
});
