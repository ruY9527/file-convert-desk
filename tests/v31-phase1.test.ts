import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  applySubtitleOffset, cuesToSrt, cuesToVtt, cuesToTranscript,
  formatSubtitleTimestamp, parseSubtitles, SubtitleConverter
} from '../src/converter/subtitle-converter';
import {
  decodeBmp, encodeBmp, ImageConverter, readSvgDimensions, sanitizeSvg
} from '../src/converter/image-converter';
import {
  decodeQuotedPrintableUtf8, markdownToOpml, opmlToMarkdown,
  OutlinePimConverter, parseIcsToSheet, parseOpml, parseVcfToSheet
} from '../src/converter/outline-pim-converter';
import { SpreadsheetConverter } from '../src/converter/spreadsheet-converter';

const SRT = `1
00:00:01,250 --> 00:00:03,000
你好，世界。

2
00:00:03,500 --> 00:00:05,750
这是第二句。今天天气不错！

3
00:00:06,000 --> 00:00:07,000
<i>Hello</i> &amp; welcome.
`;

const VTT = `WEBVTT

NOTE 这是注释

STYLE
::cue { color: red; }

00:00:01.250 --> 00:00:03.000
你好，世界。

00:00:03.500 --> 00:00:05.750
这是第二句。
`;

describe('v3.1 阶段 1：字幕 / 图片与 SVG / 大纲与 PIM', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v31p1-')); });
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

  test('字幕时间戳格式化与 SRT/VTT 解析', () => {
    expect(formatSubtitleTimestamp(3725125, 'srt')).toBe('01:02:05,125');
    expect(formatSubtitleTimestamp(3725125, 'vtt')).toBe('01:02:05.125');
    expect(formatSubtitleTimestamp(-500, 'srt')).toBe('00:00:00,000');
    const srt = parseSubtitles(SRT);
    expect(srt).toHaveLength(3);
    expect(srt[0].startMs).toBe(1250);
    expect(srt[1].text).toBe('这是第二句。今天天气不错！');
    expect(srt[2].text).toBe('Hello & welcome.');
    const vtt = parseSubtitles(VTT);
    expect(vtt).toHaveLength(2);
    expect(vtt[0].startMs).toBe(1250);
  });

  test('字幕偏移正负钳位到 >= 0，SRT ↔ VTT 往返准确', () => {
    const cues = parseSubtitles(SRT);
    const shifted = applySubtitleOffset(cues, -2000);
    expect(shifted[0].startMs).toBe(0);
    expect(shifted[0].endMs).toBe(1000);
    expect(shifted[1].startMs).toBe(1500);
    const pos = applySubtitleOffset(cues, 1500);
    expect(pos[0].startMs).toBe(2750);
    expect(cuesToSrt(pos)).toContain('00:00:02,750 --> 00:00:04,500');
    const vtt = cuesToVtt(pos);
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
    expect(vtt).toContain('00:00:02.750 --> 00:00:04.500');
    expect(parseSubtitles(vtt)[0].startMs).toBe(2750);
  });

  test('字幕转文稿：按句末标点合并自然段，可选保留时间戳', async () => {
    const cues = parseSubtitles(SRT);
    const merged = cuesToTranscript(cues);
    expect(merged.join('\n')).toContain('你好，世界。这是第二句。今天天气不错！');
    expect(merged[0]).not.toContain('[');
    const stamped = cuesToTranscript(cues, { stripTimestamps: false });
    expect(stamped[0]).toMatch(/^\[00:00:01\]/);
    const converter = new SubtitleConverter();
    const src = write('a.srt', SRT);
    const txt = await converter.convert(src, 'srt', 'txt', { targetFormat: 'txt' } as any);
    expect(asBuf(txt).toString('utf-8')).toContain('你好，世界。这是第二句。今天天气不错！');
    const md = await converter.convert(src, 'srt', 'md', { targetFormat: 'md' } as any);
    expect(asBuf(md).toString('utf-8')).toContain('# 字幕逐字稿');
    const docx = await converter.convert(src, 'srt', 'docx', { targetFormat: 'docx', subtitleOffsetMs: 1000 } as any);
    expect(asBuf(docx).length > 100).toBe(true);
    const pdf = await converter.convert(src, 'srt', 'pdf', { targetFormat: 'pdf' } as any);
    expect(!Buffer.isBuffer(pdf) && pdf.kind === 'pdf-html' && pdf.html).toContain('你好');
  });

  test('SVG 清洗脚本、事件属性、外链与 DTD', () => {
    const dirty = `<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" onload="alert(1)">
<script>alert('xss')</script>
<foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><script>evil()</script></body></foreignObject>
<a xlink:href="https://evil.example/steal"><rect width="10" height="10" onclick="evil()"/></a>
<image href="javascript:alert(1)"/>
<use href="#safe"/>
</svg>`;
    const clean = sanitizeSvg(dirty);
    expect(clean).not.toMatch(/<script|foreignObject|alert|onload|onclick/i);
    expect(clean).not.toMatch(/https:\/\/evil\.example|javascript:/i);
    expect(clean).not.toMatch(/<!DOCTYPE|<!ENTITY/i);
    expect(clean).toContain('href="#safe"');
    expect(readSvgDimensions(clean)).toEqual({ width: 100, height: 100 });
  });

  test('SVG → PNG 1x~4x 与矢量 PDF，PNG/JPG/WebP/BMP 互转', async () => {
    const { createCanvas, loadImage } = require('@napi-rs/canvas');
    const c = createCanvas(24, 16);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3366cc';
    ctx.fillRect(0, 0, 24, 16);
    const png = c.toBuffer('image/png') as Buffer;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/><script>alert(1)</script></svg>`;
    const converter = new ImageConverter();
    const svgPath = write('icon.svg', svg);
    const png1x = asBuf(await converter.convert(svgPath, 'svg', 'png', { targetFormat: 'png', svgScale: 1 } as any));
    const png3x = asBuf(await converter.convert(svgPath, 'svg', 'png', { targetFormat: 'png', svgScale: 3 } as any));
    const img1 = await loadImage(png1x);
    const img3 = await loadImage(png3x);
    expect([img1.width, img1.height]).toEqual([40, 20]);
    expect([img3.width, img3.height]).toEqual([120, 60]);
    const pdf = await converter.convert(svgPath, 'svg', 'pdf', { targetFormat: 'pdf' } as any);
    expect(!Buffer.isBuffer(pdf) && pdf.html).not.toMatch(/<script/i);

    const pngPath = write('a.png', png);
    const jpg = await converter.convert(pngPath, 'png', 'jpg', { targetFormat: 'jpg' } as any);
    expect(asBuf(jpg).subarray(0, 2).toString('hex')).toBe('ffd8');
    const webp = await converter.convert(pngPath, 'png', 'webp', { targetFormat: 'webp' } as any);
    expect(asBuf(webp).toString('ascii', 0, 4)).toBe('RIFF');
    const jpgPath = write('b.jpg', asBuf(jpg));
    const bmp = asBuf(await converter.convert(jpgPath, 'jpg', 'bmp', { targetFormat: 'bmp' } as any));
    expect(bmp.toString('ascii', 0, 2)).toBe('BM');
    expect((await loadImage(bmp)).width).toBe(24);
    const bmpPath = write('c.bmp', asBuf(bmp));
    const backPng = await converter.convert(bmpPath, 'bmp', 'png', { targetFormat: 'png' } as any);
    expect((await loadImage(backPng)).width).toBe(24);
    expect((await converter.convert(bmpPath, 'bmp', 'pdf', { targetFormat: 'pdf' } as any))).toBeDefined();
    // 纯函数编解码往返
    const raw = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]);
    expect(Array.from(decodeBmp(encodeBmp(raw, 2, 1)).rgba)).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
  });

  test('OPML ↔ Markdown 往返保留嵌套层级与 XML 转义', async () => {
    const md = `# 前端\n- HTML & CSS\n  - 语义化\n  - 布局\n- JavaScript\n## 后端\n- Node.js\n`;
    const opml = markdownToOpml(md);
    expect(opml).toContain('version="2.0"');
    expect(opml).toContain('text="HTML &amp; CSS"');
    expect(parseOpml(opml)).toHaveLength(1);
    const roundTrip = opmlToMarkdown(parseOpml(opml), 'list');
    expect(roundTrip).toContain('- 前端');
    expect(roundTrip).toContain('  - HTML & CSS');
    expect(roundTrip).toContain('    - 语义化');
    const headings = opmlToMarkdown(parseOpml(opml), 'heading');
    expect(headings).toContain('# 前端');
    expect(headings).toContain('## HTML & CSS');
    const src = write('a.opml', opml);
    const converter = new OutlinePimConverter();
    const outMd = await converter.convert(src, 'opml', 'md', { targetFormat: 'md', opmlStyle: 'list' } as any);
    expect(asBuf(outMd).toString('utf-8')).toContain('- 语义化');
    const pdf = await converter.convert(src, 'opml', 'pdf', { targetFormat: 'pdf' } as any);
    expect(!Buffer.isBuffer(pdf) && pdf.kind === 'pdf-html').toBe(true);
  });

  test('ICS / VCF 解析与中文 QUOTED-PRINTABLE 解码，直出 CSV/XLSX', async () => {
    const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:项目启动会\r\nDTSTART:20261224T090000Z\r\nDTEND:20261224T100000Z\r\nLOCATION:会议室 A\r\nDESCRIPTION:第一项\\n讨论排期\\,第二项\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
    const sheetIcs = parseIcsToSheet(ics);
    expect(sheetIcs.rows[0]).toEqual(['标题', '开始时间', '结束时间', '地点', '备注']);
    expect(sheetIcs.rows[1][0]).toBe('项目启动会');
    expect(sheetIcs.rows[1][1]).toBe('2026-12-24 09:00:00 UTC');
    expect(sheetIcs.rows[1][4]).toContain('讨论排期,第二项');
    expect(decodeQuotedPrintableUtf8('=E4=B8=AD=E6=96=87')).toBe('中文');

    const vcf = `BEGIN:VCARD\r\nVERSION:3.0\r\nFN;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:=E5=BC=A0=E4=B8=89\r\nTEL;TYPE=CELL:13800138000\r\nTEL;TYPE=WORK:010-88888888\r\nEMAIL:a@example.com\r\nORG:=E7=A4=BE=E4=BC=9A\r\nNOTE;ENCODING=QUOTED-PRINTABLE:=E4=BD=A0=E5=A5=BD=E4=B8=96=E7=95=8C\r\nEND:VCARD\r\n`;
    const sheetVcf = parseVcfToSheet(vcf);
    expect(sheetVcf.rows[1][0]).toBe('张三');
    expect(sheetVcf.rows[1][3]).toBe('13800138000\n010-88888888');
    expect(sheetVcf.rows[1][5]).toBe('社会');
    expect(sheetVcf.rows[1][7]).toBe('你好世界');

    const converter = new OutlinePimConverter();
    const vcfPath = write('c.vcf', vcf);
    const csv = await converter.convert(vcfPath, 'vcf', 'csv', { targetFormat: 'csv' } as any);
    expect(csv.toString('utf-8')).toContain('张三');
    const xlsx = await converter.convert(vcfPath, 'vcf', 'xlsx', { targetFormat: 'xlsx' } as any);
    expect(Buffer.isBuffer(xlsx) && xlsx.length > 100).toBe(true);
    const icsPath = write('c.ics', ics);
    const html = await converter.convert(icsPath, 'ics', 'html', { targetFormat: 'html' } as any);
    expect(asBuf(html).toString('utf-8')).toContain('项目启动会');
    const pdf = await converter.convert(icsPath, 'ics', 'pdf', { targetFormat: 'pdf' } as any);
    expect(!Buffer.isBuffer(pdf) && pdf.kind === 'pdf-html' && pdf.html).toContain('项目启动会');
    const csvPath = write('c.csv', asBuf(csv));
    const sheets = await new SpreadsheetConverter().readSheets(csvPath);
    expect(sheets[0].rows[1][0]).toBe('张三');
  });
});
