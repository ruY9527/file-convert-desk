import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import {
  dataToSheets, flattenObject, MAX_FLATTEN_DEPTH,
  parseData, parseDelimited, serializeData, sheetToData, DataConverter, valueToXml
} from '../src/converter/data-converter';

const OBJECTS = [
  { name: '张三', age: 28, profile: { city: '北京', tags: ['dev', 'music'] } },
  { name: '李四', age: 31, profile: { city: '上海', tags: ['design'] } }
];

describe('v3.1 阶段 3：结构化数据互转', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v31p3-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });
  const write = (name: string, content: string | Buffer) => {
    const p = path.join(tmp, name);
    fs.writeFileSync(p, content);
    return p;
  };
  const asBuf = (value: Buffer | { kind: string }): Buffer => {
    expect(Buffer.isBuffer(value)).toBe(true);
    return value as Buffer;
  };

  test('JSON ↔ YAML ↔ XML ↔ CSV ↔ TSV 互转，Pretty 与压缩', async () => {
    const jsonSrc = write('a.json', JSON.stringify(OBJECTS, null, 2));
    const converter = new DataConverter();
    const yaml = asBuf(await converter.convert(jsonSrc, 'json', 'yaml', { targetFormat: 'yaml' } as any)).toString('utf-8');
    expect(yaml).toContain('name: 张三');
    const yamlCompact = asBuf(await converter.convert(jsonSrc, 'json', 'yaml', { targetFormat: 'yaml', jsonPretty: false } as any)).toString('utf-8');
    expect(yamlCompact).toContain('{ name: 张三');
    const xml = asBuf(await converter.convert(jsonSrc, 'json', 'xml', { targetFormat: 'xml' } as any)).toString('utf-8');
    expect(xml).toContain('<root>');
    expect(xml).toContain('<name>张三</name>');
    expect(xml).toContain('<profile>');
    expect(xml).toContain('<city>北京</city>');
    const csv = asBuf(await converter.convert(jsonSrc, 'json', 'csv', { targetFormat: 'csv' } as any)).toString('utf-8');
    expect(csv).toContain('name,age,profile.city');
    expect(csv).toContain('"[""dev"",""music""]"');
    const tsv = asBuf(await converter.convert(jsonSrc, 'json', 'tsv', { targetFormat: 'tsv' } as any)).toString('utf-8');
    expect(tsv).toContain('name\tage\tprofile.city');

    // YAML → JSON 往返
    const yamlSrc = write('b.yaml', yaml);
    const backJson = JSON.parse(asBuf(await converter.convert(yamlSrc, 'yaml', 'json', { targetFormat: 'json' } as any)).toString('utf-8'));
    expect(backJson).toEqual(OBJECTS);
    // XML → JSON
    const xmlSrc = write('c.xml', xml);
    const fromXml = await parseData(fs.readFileSync(xmlSrc, 'utf-8'), 'xml');
    expect((fromXml as any).root.item.length).toBe(2);
    // TSV → CSV → JSON
    const tsvSrc = write('d.tsv', tsv);
    const fromTsv = await converter.convert(tsvSrc, 'tsv', 'json', { targetFormat: 'json' } as any);
    expect(JSON.parse(asBuf(fromTsv).toString('utf-8'))[0]['profile.city']).toBe('北京');
    expect(parseDelimited('a\tb\r\n1\t2', '\t')).toEqual([['a', 'b'], ['1', '2']]);
    expect(valueToXml({ a: '<x&y>' }, false)).toBe('<?xml version="1.0" encoding="UTF-8"?><root><a>&lt;x&amp;y&gt;</a></root>');
  });

  test('XML 解析禁用 DTD / 外部实体防 XXE', async () => {
    const evil = `<?xml version="1.0"?><!DOCTYPE root [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><root><name>&xxe;</name></root>`;
    const parsed = await parseData(evil, 'xml');
    expect(JSON.stringify(parsed)).not.toContain('root:');
    expect(JSON.stringify(parsed)).toContain('&xxe;');
    expect(serializeData(parsed, 'json')).toBeDefined();
  });

  test('flattenObject 深度上限 8，嵌套对象数组展平直出表格', async () => {
    const flat = flattenObject({ a: { b: { c: 'v' } }, list: [1, 2] });
    expect(flat).toEqual({ 'a.b.c': 'v', list: '[1,2]' });
    let deep: any = { leaf: 'bottom' };
    for (let i = 0; i < 12; i += 1) deep = { [`l${i}`]: deep };
    const deepFlat = flattenObject(deep);
    const overLimit = Object.values(deepFlat).find(v => v.includes('"leaf"'));
    expect(overLimit).toBeDefined();
    expect(Object.keys(deepFlat).length).toBeLessThanOrEqual(MAX_FLATTEN_DEPTH);

    const sheets = dataToSheets(OBJECTS);
    expect(sheets[0].rows[0]).toEqual(['name', 'age', 'profile.city', 'profile.tags']);
    expect(sheets[0].rows[1][2]).toBe('北京');
    expect(sheetToData(sheets)[0].name).toBe('张三');

    const jsonSrc = write('obj.json', JSON.stringify(OBJECTS));
    const converter = new DataConverter();
    const xlsx = await converter.convert(jsonSrc, 'json', 'xlsx', { targetFormat: 'xlsx' } as any);
    expect(asBuf(xlsx).length).toBeGreaterThan(100);
    const md = asBuf(await converter.convert(jsonSrc, 'json', 'md', { targetFormat: 'md' } as any)).toString('utf-8');
    expect(md).toContain('| name | age | profile.city');
    const html = asBuf(await converter.convert(jsonSrc, 'json', 'html', { targetFormat: 'html' } as any)).toString('utf-8');
    expect(html).toContain('<table>');
    const pdf = await converter.convert(jsonSrc, 'json', 'pdf', { targetFormat: 'pdf' } as any);
    expect(!Buffer.isBuffer(pdf) && pdf.kind === 'pdf-html' && pdf.html).toContain('张三');
  });

  test('表格（CSV / XLSX / ODS / TSV）以首行作键反导 JSON / YAML', async () => {
    const converter = new DataConverter();
    const csvSrc = write('t.csv', '姓名,城市\n张三,北京\n李四,上海\n');
    const json = JSON.parse(asBuf(await converter.convert(csvSrc, 'csv', 'json', { targetFormat: 'json' } as any)).toString('utf-8'));
    expect(json).toEqual([{ 姓名: '张三', 城市: '北京' }, { 姓名: '李四', 城市: '上海' }]);
    const yaml = asBuf(await converter.convert(csvSrc, 'csv', 'yaml', { targetFormat: 'yaml' } as any)).toString('utf-8');
    expect(yaml).toContain('姓名: 张三');

    const tsvSrc = write('t.tsv', '姓名\t城市\n王五\t广州\n');
    expect(JSON.parse(asBuf(await converter.convert(tsvSrc, 'tsv', 'json', { targetFormat: 'json' } as any)).toString('utf-8'))[0].城市).toBe('广州');

    // XLSX 反导（先用 DataConverter 生成）
    const jsonSrc = write('raw.json', JSON.stringify([{ 姓名: '赵六', 城市: '深圳' }]));
    const xlsx = asBuf(await converter.convert(jsonSrc, 'json', 'xlsx', { targetFormat: 'xlsx' } as any));
    const xlsxSrc = write('t.xlsx', xlsx);
    expect(JSON.parse(asBuf(await converter.convert(xlsxSrc, 'xlsx', 'json', { targetFormat: 'json' } as any)).toString('utf-8'))[0].姓名).toBe('赵六');

    // ODS 反导
    const zip = new JSZip();
    zip.file('content.xml', `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-row><table:table-cell><text:p>姓名</text:p></table:table-cell><table:table-cell><text:p>城市</text:p></table:table-cell></table:table-row><table:table-row><table:table-cell><text:p>孙七</text:p></table:table-cell><table:table-cell><text:p>杭州</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`);
    const odsSrc = write('t.ods', await zip.generateAsync({ type: 'nodebuffer' }));
    expect(JSON.parse(asBuf(await converter.convert(odsSrc, 'ods', 'json', { targetFormat: 'json' } as any)).toString('utf-8'))[0].城市).toBe('杭州');
  });
});
