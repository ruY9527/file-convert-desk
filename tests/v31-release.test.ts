import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import { createFileInfo } from '../src/types';
import { createAdapterRegistry, getCapabilityTable } from '../src/converter/adapters';
import { FileConverter, detectFormat, SUPPORTED_EXTENSIONS } from '../src/converter';
import {
  ACCEPT_EXTENSIONS, FORMAT_NAMES, RECOMMENDED_FORMAT,
  getFileFormat, availableTargets, defaultTargetFormat
} from '../src/renderer/utils/file';
import { getMissingKeys, LOCALES } from '../src/i18n';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf-8');

const NEW_FORMATS = [
  'srt', 'vtt', 'svg', 'bmp', 'opml', 'ics', 'vcf',
  'odt', 'ods', 'odp', 'json', 'yaml', 'xml', 'tsv'
] as const;

describe('v3.1.0 全量注册、能力表与 UI/i18n/文档契约', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v31rel-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });
  const write = (name: string, content: string | Buffer) => {
    const p = path.join(tmp, name);
    fs.writeFileSync(p, content);
    return p;
  };

  test('版本全面对齐，四语言无缺键', () => {
    const pkg = JSON.parse(read('package.json'));
    const minor = pkg.version.split('.').slice(0, 2).join('.');
    expect(pkg.dependencies.yaml).toBeDefined();
    expect(read('src/renderer/config/release-notes.ts')).toContain("version: '3.1.0'");
    expect(read('CHANGELOG.md')).toContain('## v3.1.0');
    expect(read('README.md')).toContain('v3.1');
    expect(read('website/src/config/site.ts')).toContain(`v${minor} · 完全离线`);
    for (const locale of LOCALES) expect(getMissingKeys(locale.value)).toEqual([]);
  });

  test('策略注册表覆盖全部 28 种输入格式，能力表精确且不含自身', () => {
    const registry = createAdapterRegistry();
    const table = getCapabilityTable(registry);
    expect(registry.size).toBe(28);
    expect(Object.keys(table)).toHaveLength(28);
    expect(registry.get('md')!.supportedTargets).toContain('opml');
    for (const [source, targets] of Object.entries(table)) {
      expect(targets.length).toBeGreaterThan(0);
      expect(targets).not.toContain(source);
    }
    expect(table.srt).toContain('vtt');
    expect(table.srt).toContain('docx');
    expect(table.vtt).toContain('srt');
    expect(table.svg).toEqual(expect.arrayContaining(['png', 'jpg', 'webp', 'bmp', 'pdf']));
    expect(table.png).toEqual(expect.arrayContaining(['jpg', 'webp', 'bmp', 'pdf']));
    expect(table.opml).toContain('md');
    expect(table.md).toContain('opml');
    expect(table.ics).toEqual(['csv', 'xlsx', 'html', 'pdf']);
    expect(table.vcf).toEqual(['csv', 'xlsx', 'html', 'pdf']);
    expect(table.odt).toEqual(['docx', 'pdf', 'md', 'html', 'txt']);
    expect(table.ods).toEqual(expect.arrayContaining(['xlsx', 'csv', 'json', 'yaml', 'xml', 'tsv']));
    expect(table.odp).toEqual(['md', 'html', 'pdf', 'docx', 'txt']);
    expect(table.json).toEqual(expect.arrayContaining(['yaml', 'xml', 'tsv', 'csv', 'xlsx', 'md', 'html', 'pdf']));
    expect(table.csv).toEqual(expect.arrayContaining(['json', 'yaml', 'xml', 'tsv', 'xlsx', 'pdf']));
    expect(availableTargets('srt')).not.toContain('srt');
    expect(defaultTargetFormat('json', 'json')).toBe('yaml');
  });

  test('扩展名检测、文件筛选与 FORMAT_NAMES / RECOMMENDED_FORMAT 完整同步', () => {
    const exts = ['.srt', '.vtt', '.svg', '.bmp', '.opml', '.ics', '.vcf',
      '.odt', '.ods', '.odp', '.json', '.yaml', '.yml', '.xml', '.tsv'];
    for (const ext of exts) expect(SUPPORTED_EXTENSIONS).toContain(ext);
    expect(detectFormat('a.yml')).toBe('yaml');
    expect(detectFormat('a.tsv')).toBe('tsv');
    expect(detectFormat('a.ODS')).toBe('ods');
    expect(() => detectFormat('legacy.doc')).toThrow();
    expect(getFileFormat('notes.YML')).toBe('yaml');
    expect(getFileFormat('sheet.tsv')).toBe('tsv');
    for (const format of [...Object.keys(FORMAT_NAMES) as (keyof typeof FORMAT_NAMES)[]]) {
      expect(FORMAT_NAMES[format]).toBeTruthy();
      expect((RECOMMENDED_FORMAT as Record<string, string>)[format]).toBeTruthy();
      if (format !== 'rtf') expect(ACCEPT_EXTENSIONS).toContain(`.${format}`);
    }
    for (const format of NEW_FORMATS) {
      expect(FORMAT_NAMES[format]).toBeTruthy();
      expect((RECOMMENDED_FORMAT as Record<string, string>)[format]).toBeTruthy();
    }
    expect(createFileInfo('/a.srt', 'a.srt', 'srt', 10).format).toBe('srt');
  });

  test('端到端 FileConverter 走通全部新类别（100% 离线）', async () => {
    const converter = new FileConverter(async () => Buffer.from('%PDF-1.4\n%%EOF'));
    const srt = write('a.srt', '1\n00:00:01,000 --> 00:00:02,000\n你好世界。\n');
    const vtt = await converter.convert(srt, { targetFormat: 'vtt', outputDir: tmp, subtitleOffsetMs: -500 });
    expect(vtt.success).toBe(true);
    expect(fs.readFileSync(vtt.outputPath!, 'utf-8')).toContain('00:00:00.500 --> 00:00:01.500');
    const txt = await converter.convert(srt, { targetFormat: 'txt', outputDir: tmp });
    expect(fs.readFileSync(txt.outputPath!, 'utf-8')).toContain('你好世界。');

    const svg = write('a.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><script>alert(1)</script><rect width="20" height="10" fill="red"/></svg>');
    const png = await converter.convert(svg, { targetFormat: 'png', outputDir: tmp, svgScale: 2 });
    expect(png.success).toBe(true);
    expect(fs.readFileSync(png.outputPath!).subarray(1, 4).toString()).toBe('PNG');

    const opml = write('a.opml', '<?xml version="1.0"?><opml version="2.0"><body><outline text="根节点"><outline text="子节点"/></outline></body></opml>');
    const md = await converter.convert(opml, { targetFormat: 'md', outputDir: tmp });
    expect(fs.readFileSync(md.outputPath!, 'utf-8')).toContain('- 子节点');
    const backOpml = await converter.convert(md.outputPath!, { targetFormat: 'opml', outputDir: tmp });
    expect(backOpml.success).toBe(true);
    expect(fs.readFileSync(backOpml.outputPath!, 'utf-8')).toContain('text="根节点"');

    const ics = write('a.ics', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:周会\r\nDTSTART:20261224T090000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
    const icsCsv = await converter.convert(ics, { targetFormat: 'csv', outputDir: tmp });
    expect(fs.readFileSync(icsCsv.outputPath!, 'utf-8')).toContain('周会');

    const zip = new JSZip();
    zip.file('content.xml', `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><office:body><office:text><text:h text:outline-level="1">标题</text:h><text:p>正文</text:p></office:text></office:body></office:document-content>`);
    const odt = write('a.odt', await zip.generateAsync({ type: 'nodebuffer' }));
    const odtDocx = await converter.convert(odt, { targetFormat: 'docx', outputDir: tmp });
    expect(odtDocx.success).toBe(true);

    const json = write('a.json', JSON.stringify([{ name: '张三', meta: { city: '北京' } }]));
    const yaml = await converter.convert(json, { targetFormat: 'yaml', outputDir: tmp });
    expect(fs.readFileSync(yaml.outputPath!, 'utf-8')).toContain('name: 张三');
    const csv = write('a.csv', '姓名,城市\n李四,上海\n');
    const csvJson = await converter.convert(csv, { targetFormat: 'json', outputDir: tmp });
    expect(JSON.parse(fs.readFileSync(csvJson.outputPath!, 'utf-8'))[0].城市).toBe('上海');
  });

  test('官网格式矩阵与桌面端 28 种输入格式完整同步', () => {
    const site = read('website/src/config/site.ts');
    const formats = [...site.matchAll(/\{ id: '([a-z]+)', label: '[^']+', ext: '\.[a-z]+', tone:/g)].map(m => m[1]);
    expect(formats).toHaveLength(28);
    for (const format of formats) expect(RECOMMENDED_FORMAT[format as keyof typeof RECOMMENDED_FORMAT]).toBeTruthy();
    expect(site).toContain("id: 'odt'");
    expect(site).toContain("id: 'srt'");
    expect(site).toContain("id: 'json'");
    expect(site).toContain('28 种');
    expect(read('README.md')).toContain('.odt/.ods/.odp');
  });
});
