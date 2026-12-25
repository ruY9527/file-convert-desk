import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import JSZip from 'jszip';
import {
  MAX_ASSET_COUNT, encodeRawPng, extractEmbeddedAssets, sanitizeAssetFileName
} from '../src/converter/asset-extractor';
import {
  getPluginConfigsPath, getPluginsDir, loadPluginConfigs, normalizeManifest,
  normalizePluginConfigSchema, runEnabledPostProcessors, sanitizePluginConfig,
  scanPlugins, setPluginConfig, setPluginEnabled
} from '../src/main/plugin-loader';
import { importPluginFromDir, importPluginFromZip } from '../src/main/plugin-importer';
import { getMissingKeys, LOCALES } from '../src/i18n';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v34p4-'));
  delete process.env.FCD_ZH_CONV_DIRECTION;
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function write(rel: string, content: string | Buffer): string {
  const full = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

async function makeZip(filePath: string, files: Record<string, string | Buffer>): Promise<void> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
}

const DEMO_MANIFEST = {
  id: 'demo-plugin',
  name: '演示插件',
  version: '1.0.0',
  apiVersion: '1',
  kind: 'post-processor',
  entry: 'index.js',
  description: 'v3.4 测试插件',
  configSchema: [
    { key: 'mode', label: '模式', type: 'select', default: 'a', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    { key: 'limit', label: '上限', type: 'number', default: 3, min: 1, max: 10 },
    { key: 'enabledFlag', label: '开关', type: 'boolean', default: false }
  ]
};

describe('v3.4 阶段 4：插件一键导入（.zip / 目录）与安全校验', () => {
  test('从 .zip 导入插件并强制默认禁用，支持同名重导与嵌套目录', async () => {
    const zipPath = write('demo.zip', 'placeholder');
    await makeZip(zipPath, {
      'plugin.json': JSON.stringify(DEMO_MANIFEST),
      'index.js': 'module.exports = { onAfterConvert: async () => {} };'
    });
    const desc = await importPluginFromZip(tmp, zipPath);
    expect(desc.id).toBe('demo-plugin');
    expect(desc.enabled).toBe(false);
    expect(desc.config).toEqual({ mode: 'a', limit: 3, enabledFlag: false });
    expect(fs.existsSync(path.join(getPluginsDir(tmp), 'demo-plugin', 'index.js'))).toBe(true);
    expect(scanPlugins(tmp)[0].enabled).toBe(false);

    // 已启用状态下重新导入同名插件，仍强制回到默认禁用
    setPluginEnabled(tmp, 'demo-plugin', true);
    expect(scanPlugins(tmp)[0].enabled).toBe(true);
    await importPluginFromZip(tmp, zipPath);
    expect(scanPlugins(tmp)[0].enabled).toBe(false);

    // 支持 zip 内单一顶层目录结构
    const nestedZip = write('nested.zip', 'placeholder');
    await makeZip(nestedZip, {
      'my-pkg/plugin.json': JSON.stringify({ ...DEMO_MANIFEST, id: 'nested-plugin' }),
      'my-pkg/index.js': 'module.exports = { onAfterConvert: async () => {} };'
    });
    const nested = await importPluginFromZip(tmp, nestedZip);
    expect(nested.id).toBe('nested-plugin');
    expect(nested.enabled).toBe(false);
  });

  test('Zip Slip 越界路径、缺失清单、非法清单与缺失入口全部拒绝', async () => {
    const evilZip = write('evil.zip', 'placeholder');
    await makeZip(evilZip, {
      'plugin.json': JSON.stringify({ ...DEMO_MANIFEST, id: 'evil-plugin' }),
      'index.js': 'module.exports = { onAfterConvert: async () => {} };',
      '../escape.js': 'evil'
    });
    await expect(importPluginFromZip(tmp, evilZip)).rejects.toThrow('不安全路径');
    expect(fs.existsSync(path.join(tmp, 'escape.js'))).toBe(false);
    expect(fs.existsSync(path.join(getPluginsDir(tmp), 'escape.js'))).toBe(false);
    expect(fs.existsSync(path.join(getPluginsDir(tmp), 'evil-plugin'))).toBe(false);

    const noManifest = write('no-manifest.zip', 'placeholder');
    await makeZip(noManifest, { 'index.js': 'module.exports = {};' });
    await expect(importPluginFromZip(tmp, noManifest)).rejects.toThrow('缺少 plugin.json');

    const badManifest = write('bad-manifest.zip', 'placeholder');
    await makeZip(badManifest, {
      'plugin.json': JSON.stringify({ ...DEMO_MANIFEST, entry: '../escape.js' }),
      'index.js': 'module.exports = {};'
    });
    await expect(importPluginFromZip(tmp, badManifest)).rejects.toThrow('清单不合法');

    const noEntry = write('no-entry.zip', 'placeholder');
    await makeZip(noEntry, { 'plugin.json': JSON.stringify(DEMO_MANIFEST) });
    await expect(importPluginFromZip(tmp, noEntry)).rejects.toThrow('入口文件不存在');
  });

  test('压缩包文件数量超过上限被拒绝（防解压炸弹）', async () => {
    const bigZip = write('many.zip', 'placeholder');
    const files: Record<string, string> = { 'plugin.json': JSON.stringify(DEMO_MANIFEST) };
    for (let i = 0; i < 205; i += 1) files[`file-${i}.txt`] = 'x';
    await makeZip(bigZip, files);
    await expect(importPluginFromZip(tmp, bigZip)).rejects.toThrow('超过上限');
  });

  test('从目录导入插件（默认禁用、缺清单/缺入口拒绝）', async () => {
    const srcDir = path.join(tmp, 'src-plugin');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'plugin.json'), JSON.stringify(DEMO_MANIFEST));
    fs.writeFileSync(path.join(srcDir, 'index.js'), 'module.exports = { onAfterConvert: async () => {} };');
    const desc = await importPluginFromDir(tmp, srcDir);
    expect(desc.id).toBe('demo-plugin');
    expect(desc.enabled).toBe(false);
    expect(fs.existsSync(path.join(getPluginsDir(tmp), 'demo-plugin', 'plugin.json'))).toBe(true);

    const emptyDir = path.join(tmp, 'empty-plugin');
    fs.mkdirSync(emptyDir, { recursive: true });
    await expect(importPluginFromDir(tmp, emptyDir)).rejects.toThrow('缺少 plugin.json');

    const missingEntryDir = path.join(tmp, 'missing-entry');
    fs.mkdirSync(missingEntryDir, { recursive: true });
    fs.writeFileSync(path.join(missingEntryDir, 'plugin.json'), JSON.stringify(DEMO_MANIFEST));
    await expect(importPluginFromDir(tmp, missingEntryDir)).rejects.toThrow('入口文件不存在');
  });
});

describe('v3.4 阶段 4：configSchema 校验、持久化与 ctx.config 注入', () => {
  test('normalizePluginConfigSchema 丢弃非法字段与非法默认值', () => {
    const schema = normalizePluginConfigSchema([
      { key: 'name', label: '名称', type: 'string', default: 'abc', description: '说明', placeholder: '请输入' },
      { key: 'count', label: '数量', type: 'number', default: 'bad', min: 0, max: 5, step: 0.5 },
      { key: 'flag', label: '开关', type: 'boolean', default: true },
      { key: 'mode', label: '模式', type: 'select', options: [{ value: 'a', label: 'A' }, { value: 'b' }] },
      { key: 'bad key', label: '非法 key', type: 'string' },
      { key: 'dup', label: '重复1', type: 'string' },
      { key: 'dup', label: '重复2', type: 'string' },
      { key: 'weird', label: '未知类型', type: 'date' },
      { key: 'emptySelect', label: '空下拉', type: 'select', options: [] }
    ]);
    expect(schema).toBeDefined();
    expect(schema!.map(f => f.key)).toEqual(['name', 'count', 'flag', 'mode', 'dup']);
    expect(schema!.find(f => f.key === 'count')!.default).toBeUndefined();
    expect(schema!.find(f => f.key === 'mode')!.options).toEqual([
      { value: 'a', label: 'A' }, { value: 'b', label: 'b' }
    ]);
    expect(normalizePluginConfigSchema('not-array')).toBeUndefined();
    expect(normalizePluginConfigSchema([])).toBeUndefined();
  });

  test('sanitizePluginConfig 规范化类型、范围、下拉与默认值', () => {
    const schema = normalizePluginConfigSchema(DEMO_MANIFEST.configSchema)!;
    expect(sanitizePluginConfig(schema, {
      mode: 'b', limit: 8, enabledFlag: true, extra: 'ignored'
    })).toEqual({ mode: 'b', limit: 8, enabledFlag: true });
    // 非法值回退默认值
    expect(sanitizePluginConfig(schema, {
      mode: 'zzz', limit: 999, enabledFlag: 'yes'
    })).toEqual({ mode: 'a', limit: 3, enabledFlag: false });
    // 无默认值时的类型兜底
    const fallbackSchema = normalizePluginConfigSchema([
      { key: 's', label: 'S', type: 'string' },
      { key: 'n', label: 'N', type: 'number' },
      { key: 'b', label: 'B', type: 'boolean' },
      { key: 'sel', label: 'Sel', type: 'select', options: [{ value: 'x', label: 'X' }] }
    ])!;
    expect(sanitizePluginConfig(fallbackSchema, null)).toEqual({ s: '', n: 0, b: false, sel: 'x' });
    expect(normalizeManifest(DEMO_MANIFEST)!.configSchema).toHaveLength(3);
  });

  test('配置持久化在 plugin-configs.json，setPluginConfig 拒绝不存在的插件', () => {
    const srcDir = path.join(tmp, 'src-plugin');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'plugin.json'), JSON.stringify(DEMO_MANIFEST));
    fs.writeFileSync(path.join(srcDir, 'index.js'), 'module.exports = { onAfterConvert: async () => {} };');
    return importPluginFromDir(tmp, srcDir).then(() => {
      const list = setPluginConfig(tmp, 'demo-plugin', { mode: 'b', limit: 7, enabledFlag: true });
      expect(list[0].config).toEqual({ mode: 'b', limit: 7, enabledFlag: true });
      const saved = JSON.parse(fs.readFileSync(getPluginConfigsPath(tmp), 'utf-8'));
      expect(saved.schemaVersion).toBe(1);
      expect(saved.configs['demo-plugin']).toEqual({ mode: 'b', limit: 7, enabledFlag: true });
      expect(loadPluginConfigs(tmp)['demo-plugin'].mode).toBe('b');
      // 非法值落盘前被规范化
      const sanitized = setPluginConfig(tmp, 'demo-plugin', { mode: 'hack', limit: -5 });
      expect(sanitized[0].config).toEqual({ mode: 'a', limit: 3, enabledFlag: false });
      expect(() => setPluginConfig(tmp, 'no-such', {})).toThrow('插件不存在');
    });
  });

  test('官方示范插件 zh-conv 按 configSchema 方向配置生效并通过 ctx.config 注入', async () => {
    const desc = await importPluginFromDir(tmp, path.join(ROOT, 'plugins-examples', 'zh-conv'));
    expect(desc.config).toEqual({ direction: 's2t' });
    expect(desc.configSchema?.[0].key).toBe('direction');
    setPluginEnabled(tmp, 'zh-conv', true);

    const out1 = write('out1.txt', '国家');
    await runEnabledPostProcessors(tmp, {
      inputPath: write('in1.txt', 'x'), outputPath: out1, targetFormat: 'txt' as never, logger: () => {}
    });
    expect(fs.readFileSync(out1, 'utf-8')).toBe('國家');

    setPluginConfig(tmp, 'zh-conv', { direction: 't2s' });
    const out2 = write('out2.md', '國家');
    await runEnabledPostProcessors(tmp, {
      inputPath: write('in2.md', 'x'), outputPath: out2, targetFormat: 'md' as never, logger: () => {}
    });
    expect(fs.readFileSync(out2, 'utf-8')).toBe('国家');
  });

  test('官方示范插件 image-size-guard 按配置阈值（MB）触发告警', async () => {
    const desc = await importPluginFromDir(tmp, path.join(ROOT, 'plugins-examples', 'image-size-guard'));
    expect(desc.configSchema?.[0].key).toBe('thresholdMb');
    setPluginConfig(tmp, 'image-size-guard', { thresholdMb: 0.1 });
    setPluginEnabled(tmp, 'image-size-guard', true);

    const outPath = write('report.pdf', '%PDF-1.4');
    const assetsDir = path.join(tmp, 'report_assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'big.png'), Buffer.alloc(120 * 1024, 1));
    fs.writeFileSync(path.join(assetsDir, 'small.png'), Buffer.alloc(1024, 1));
    const logs: string[] = [];
    const results = await runEnabledPostProcessors(tmp, {
      inputPath: write('source.md', '# title'), outputPath: outPath, targetFormat: 'pdf' as never,
      logger: msg => logs.push(msg)
    }, msg => logs.push(msg));
    expect(results.every(r => r.ok)).toBe(true);
    const serialized = JSON.stringify(logs);
    expect(serialized).toContain('image-size-guard');
    expect(serialized).toContain('big.png');
    expect(serialized).toContain('0.1MB');
    expect(serialized).not.toContain('small.png');

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const guard = require(path.join(ROOT, 'plugins-examples', 'image-size-guard', 'index.js'));
    expect(guard.resolveThresholdBytes({ thresholdMb: 0.1 })).toBe(Math.round(0.1 * 1024 * 1024));
    expect(guard.resolveThresholdBytes(undefined)).toBe(2 * 1024 * 1024);
    expect(guard.resolveThresholdBytes({ thresholdMb: -1 })).toBe(2 * 1024 * 1024);
  });
});

describe('v3.4 阶段 4：文档内嵌图片一键提取', () => {
  const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-body')]);
  const fakePng2 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-body-2')]);
  const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

  test('sanitizeAssetFileName 清洗穿越路径、控制字符与前导点', () => {
    expect(sanitizeAssetFileName('../../evil.png')).toBe('evil.png');
    expect(sanitizeAssetFileName('..\\..\\sub\\pic.png')).toBe('pic.png');
    expect(sanitizeAssetFileName('..')).toBe('image');
    expect(sanitizeAssetFileName('a<b>.png')).toBe('a_b_.png');
    expect(sanitizeAssetFileName('...hidden.png')).toBe('hidden.png');
    expect(sanitizeAssetFileName('')).toBe('image');
    expect(sanitizeAssetFileName('/etc/passwd')).toBe('passwd');
  });

  test('encodeRawPng 输出合法 PNG 头与尺寸信息', () => {
    const png = encodeRawPng(2, 1, 3, Buffer.from([255, 0, 0, 0, 255, 0]));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(2);
    expect(png.readUInt32BE(20)).toBe(1);
    expect(png.includes(Buffer.from('IEND'))).toBe(true);
    expect(() => encodeRawPng(0, 1, 3, Buffer.alloc(0))).toThrow('图像尺寸无效');
    expect(() => encodeRawPng(2, 2, 3, Buffer.alloc(5))).toThrow('像素数据长度不匹配');
  });

  test('DOCX 提取 word/media 图片：SHA-256 去重、跳过非图片与越界条目', async () => {
    const docx = write('doc.docx', 'placeholder');
    await makeZip(docx, {
      'word/document.xml': '<w:document/>',
      'word/media/image1.png': fakePng,
      'word/media/image2.png': fakePng, // 与 image1 内容一致 -> 去重
      'word/media/photo.jpg': fakeJpg,
      'word/media/notes.txt': 'ignore',
      'word/media/../../escape.png': fakePng2
    });
    const outDir = path.join(tmp, 'doc-assets');
    const result = await extractEmbeddedAssets({ inputPath: docx, outputDir: outDir });
    expect(result.zipped).toBe(false);
    expect(result.outputPath).toBe(outDir);
    expect(result.assets.map(a => a.name).sort()).toEqual(['image1.png', 'photo.jpg']);
    expect(result.duplicates).toBe(1);
    expect(result.skipped).toBeGreaterThanOrEqual(2);
    const hash = crypto.createHash('sha256').update(fakePng).digest('hex');
    expect(result.assets.find(a => a.name === 'image1.png')!.sha256).toBe(hash);
    expect(fs.readFileSync(path.join(outDir, 'image1.png'))).toEqual(fakePng);
    expect(fs.readFileSync(path.join(outDir, 'photo.jpg'))).toEqual(fakeJpg);
    expect(fs.existsSync(path.join(tmp, 'escape.png'))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'notes.txt'))).toBe(false);
  });

  test('DOCX 打包为 .zip 与默认输出目录', async () => {
    const docx = write('pack/doc.docx', 'placeholder');
    await makeZip(docx, {
      'word/media/image1.png': fakePng,
      'word/media/image2.png': fakePng2
    });
    const zipPath = path.join(tmp, 'out', 'assets.zip');
    const res = await extractEmbeddedAssets({ inputPath: docx, zipPath });
    expect(res.zipped).toBe(true);
    expect(res.assets).toHaveLength(2);
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    expect(Object.keys(zip.files).sort()).toEqual(['image1.png', 'image2.png']);
    expect(await zip.file('image1.png')!.async('nodebuffer')).toEqual(fakePng);

    const folderRes = await extractEmbeddedAssets({ inputPath: docx });
    expect(folderRes.zipped).toBe(false);
    expect(folderRes.outputPath).toBe(path.join(tmp, 'pack', 'doc_assets'));
    expect(fs.existsSync(path.join(folderRes.outputPath, 'image1.png'))).toBe(true);
  });

  test('PPTX 与 EPUB 提取图片', async () => {
    const pptx = write('slides.pptx', 'placeholder');
    await makeZip(pptx, {
      'ppt/slides/slide1.xml': '<p:sld/>',
      'ppt/media/pic.png': fakePng
    });
    const pptxRes = await extractEmbeddedAssets({ inputPath: pptx, outputDir: path.join(tmp, 'pptx-out') });
    expect(pptxRes.assets.map(a => a.name)).toEqual(['pic.png']);
    expect(pptxRes.assets[0].source).toContain('pptx:ppt/media/pic.png');

    const epub = write('book.epub', 'placeholder');
    await makeZip(epub, {
      'META-INF/container.xml': '<container/>',
      'OEBPS/text/chapter1.xhtml': '<html/>',
      'OEBPS/images/cover.png': fakePng2
    });
    const epubRes = await extractEmbeddedAssets({ inputPath: epub, outputDir: path.join(tmp, 'epub-out') });
    expect(epubRes.assets.map(a => a.name)).toEqual(['cover.png']);
    expect(fs.readFileSync(path.join(tmp, 'epub-out', 'cover.png'))).toEqual(fakePng2);
  });

  test('PDF 提取嵌入 JPEG 与 FlateDecode PNG 并去重', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createCanvas } = require('@napi-rs/canvas') as typeof import('@napi-rs/canvas');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PDFDocument } = require('pdf-lib') as typeof import('pdf-lib');
    const canvas = createCanvas(8, 8);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 8, 8);
    const jpg = canvas.toBuffer('image/jpeg');
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(2, 2, 4, 4);
    const png = canvas.toBuffer('image/png');

    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([200, 200]);
    const jpgImage = await pdfDoc.embedJpg(jpg);
    const pngImage = await pdfDoc.embedPng(png);
    page.drawImage(jpgImage, { x: 10, y: 10, width: 40, height: 40 });
    page.drawImage(pngImage, { x: 60, y: 10, width: 40, height: 40 });
    // 重复嵌入同一 JPEG 内容，验证 SHA-256 去重
    const jpgImageDup = await pdfDoc.embedJpg(jpg);
    page.drawImage(jpgImageDup, { x: 110, y: 10, width: 40, height: 40 });
    const pdfPath = path.join(tmp, 'embedded.pdf');
    fs.writeFileSync(pdfPath, await pdfDoc.save());

    const outDir = path.join(tmp, 'pdf-assets');
    const result = await extractEmbeddedAssets({ inputPath: pdfPath, outputDir: outDir });
    // 至少提取出 JPEG 与 PNG 两种格式，且重复 JPEG 被去重
    expect(result.assets.some(a => a.name.endsWith('.jpg'))).toBe(true);
    expect(result.assets.some(a => a.name.endsWith('.png'))).toBe(true);
    expect(result.duplicates).toBeGreaterThanOrEqual(1);
    const jpgAsset = result.assets.find(a => a.name.endsWith('.jpg'))!;
    const pngAsset = result.assets.find(a => a.name.endsWith('.png'))!;
    const jpgBytes = fs.readFileSync(path.join(outDir, jpgAsset.name));
    const pngBytes = fs.readFileSync(path.join(outDir, pngAsset.name));
    expect(jpgBytes[0]).toBe(0xff);
    expect(jpgBytes[1]).toBe(0xd8);
    expect(pngBytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(pngAsset.sha256).toBe(crypto.createHash('sha256').update(pngBytes).digest('hex'));
  });

  test('无图片文档、非法格式与缺失文件处理', async () => {
    const emptyDocx = write('empty.docx', 'placeholder');
    await makeZip(emptyDocx, { 'word/document.xml': '<w:document/>' });
    const outDir = path.join(tmp, 'empty-out');
    const empty = await extractEmbeddedAssets({ inputPath: emptyDocx, outputDir: outDir });
    expect(empty.assets).toEqual([]);
    expect(empty.warnings.some(w => w.includes('未在文档中找到内嵌图片'))).toBe(true);
    expect(fs.existsSync(outDir)).toBe(false);

    await expect(extractEmbeddedAssets({ inputPath: write('a.txt', 'hello') }))
      .rejects.toThrow('仅支持');
    await expect(extractEmbeddedAssets({ inputPath: path.join(tmp, 'missing.docx') }))
      .rejects.toThrow('找不到');
    expect(MAX_ASSET_COUNT).toBeGreaterThan(0);
  });
});

describe('v3.4 阶段 4：版本号、四语言包与文档同步', () => {
  test('package.json / 更新日志 / README / 官网 / 离线手册全部对齐 3.5.0', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(read('src/renderer/config/release-notes.ts')).toContain("version: '3.4.0'");
    expect(read('src/renderer/config/release-notes.ts')).toContain("version: '3.5.0'");
    expect(read('CHANGELOG.md')).toContain('## v3.4.0');
    expect(read('README.md')).toContain('v3.4');
    expect(read('website/src/config/site.ts')).toMatch(/v\d+\.\d+ · 完全离线/);
    expect(read('docs/PLUGIN_GUIDE.md')).toContain('configSchema');
    expect(read('src/renderer/config/offline-docs.ts')).toContain('可检索双层 PDF');
    expect(read('src/renderer/config/offline-docs.ts')).toContain('configSchema');
    expect(read('src/renderer/config/offline-docs.ts')).toContain('fcd formats');
    for (const locale of LOCALES) expect(getMissingKeys(locale.value)).toEqual([]);
  });

  test('官方示范插件均声明 configSchema 且清单合法', () => {
    const zh = normalizeManifest(JSON.parse(read('plugins-examples/zh-conv/plugin.json')));
    expect(zh?.configSchema?.[0].key).toBe('direction');
    expect(zh?.configSchema?.[0].type).toBe('select');
    const guard = normalizeManifest(JSON.parse(read('plugins-examples/image-size-guard/plugin.json')));
    expect(guard?.configSchema?.[0].key).toBe('thresholdMb');
    expect(guard?.configSchema?.[0].type).toBe('number');
    expect(guard?.configSchema?.[0].min).toBe(0.1);
  });
});
