import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  disableAllPlugins, getPluginsDir, loadEnabledPlugin, normalizeManifest,
  runEnabledPostProcessors, scanPlugins, setPluginEnabled
} from '../src/main/plugin-loader';
import type { FileFormat } from '../src/types';

const ROOT = path.resolve(__dirname, '..');
const EXAMPLES = path.join(ROOT, 'plugins-examples');
const PLUGIN_IDS = ['zh-conv', 'sha256-checksum', 'image-size-guard'];

function installExamples(userData: string): void {
  const targetDir = getPluginsDir(userData);
  fs.mkdirSync(targetDir, { recursive: true });
  for (const id of PLUGIN_IDS) {
    fs.cpSync(path.join(EXAMPLES, id), path.join(targetDir, id), { recursive: true });
  }
}

function makeContext(outputPath: string) {
  const logs: string[] = [];
  return {
    ctx: {
      inputPath: path.join(path.dirname(outputPath), 'source.md'),
      outputPath,
      targetFormat: 'md' as FileFormat,
      logger: (message: string) => logs.push(message)
    },
    logs
  };
}

describe('v3.3 阶段 2：3 个官方示范插件联调与错误隔离', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v33-plugins-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); delete process.env.FCD_ZH_CONV_DIRECTION; });

  test('3 个示范插件清单均符合 plugin.json 规范且默认禁用', () => {
    installExamples(tmp);
    const descriptors = scanPlugins(tmp);
    expect(descriptors).toHaveLength(3);
    for (const descriptor of descriptors) {
      expect(descriptor.error).toBeUndefined();
      expect(descriptor.enabled).toBe(false);
      expect(normalizeManifest(JSON.parse(fs.readFileSync(path.join(descriptor.dir, 'plugin.json'), 'utf-8')))).not.toBeNull();
      expect(loadEnabledPlugin(descriptor)).toBeNull();
    }
  });

  test('显式启用后 3 个插件全部真实执行并产出预期效果', async () => {
    installExamples(tmp);
    for (const id of PLUGIN_IDS) setPluginEnabled(tmp, id, true);

    const workDir = path.join(tmp, 'work');
    fs.mkdirSync(path.join(workDir, 'demo_assets'), { recursive: true });
    // 使用 .pdf 输出：zh-conv 按扩展名跳过，确保校验和反映最终文件内容
    const outputPath = path.join(workDir, 'demo.pdf');
    fs.writeFileSync(outputPath, Buffer.from('%PDF-1.4 demo payload'), 'utf-8');
    fs.writeFileSync(path.join(workDir, 'demo_assets', 'small.png'), Buffer.alloc(1024), 'utf-8');
    fs.writeFileSync(path.join(workDir, 'demo_assets', 'huge.png'), Buffer.alloc(2 * 1024 * 1024 + 1), 'utf-8');

    const { ctx, logs } = makeContext(outputPath);
    const results = await runEnabledPostProcessors(tmp, ctx, msg => logs.push(msg));
    expect(results).toHaveLength(3);
    expect(results.every(r => r.ok)).toBe(true);

    // sha256-checksum：sha256sum 兼容格式且摘要与最终文件一致
    const shaPath = `${outputPath}.sha256`;
    expect(fs.existsSync(shaPath)).toBe(true);
    const line = fs.readFileSync(shaPath, 'utf-8');
    expect(line).toMatch(/^[0-9a-f]{64}  demo\.pdf\n$/);
    const expected = crypto.createHash('sha256').update(fs.readFileSync(outputPath)).digest('hex');
    expect(line.startsWith(expected)).toBe(true);

    // image-size-guard：仅对超 2MB 图片告警
    expect(logs.some(l => l.includes('[image-size-guard]') && l.includes('huge.png') && l.includes('2MB'))).toBe(true);
    expect(logs.some(l => l.includes('small.png'))).toBe(false);
  });

  test('zh-conv 默认简→繁，且支持繁→简方向与仅处理文本输出', async () => {
    installExamples(tmp);
    setPluginEnabled(tmp, 'zh-conv', true);

    const s2tPath = path.join(tmp, 's2t.md');
    fs.writeFileSync(s2tPath, '# 简体中文测试\n这是文件转换助手的演示文档。\n', 'utf-8');
    await runEnabledPostProcessors(tmp, makeContext(s2tPath).ctx);
    const s2tText = fs.readFileSync(s2tPath, 'utf-8');
    expect(s2tText).toContain('簡體中文測試');
    expect(s2tText).toContain('文件轉換助手');

    process.env.FCD_ZH_CONV_DIRECTION = 't2s';
    installExamples(tmp);
    setPluginEnabled(tmp, 'zh-conv', true);
    process.env.FCD_ZH_CONV_DIRECTION = 't2s';

    const mdPath = path.join(tmp, 't2s.md');
    fs.writeFileSync(mdPath, '繁體中文測試', 'utf-8');
    await runEnabledPostProcessors(tmp, makeContext(mdPath).ctx);
    expect(fs.readFileSync(mdPath, 'utf-8')).toBe('繁体中文测试');

    const binPath = path.join(tmp, 'blob.bin');
    fs.writeFileSync(binPath, '简体不处理', 'utf-8');
    await runEnabledPostProcessors(tmp, { ...makeContext(binPath).ctx, targetFormat: 'pdf' as FileFormat });
    expect(fs.readFileSync(binPath, 'utf-8')).toBe('简体不处理');
  });

  test('单个异常插件被隔离，不影响其余示范插件正常执行', async () => {
    installExamples(tmp);
    for (const id of PLUGIN_IDS) setPluginEnabled(tmp, id, true);
    const boomDir = path.join(getPluginsDir(tmp), 'boom');
    fs.mkdirSync(boomDir, { recursive: true });
    fs.writeFileSync(path.join(boomDir, 'plugin.json'), JSON.stringify({
      id: 'boom', name: 'boom', version: '1.0.0', apiVersion: '1', kind: 'post-processor', entry: 'index.js'
    }));
    fs.writeFileSync(path.join(boomDir, 'index.js'), 'module.exports = { onAfterConvert: async () => { throw new Error("boom crashed"); } };');
    setPluginEnabled(tmp, 'boom', true);

    const outputPath = path.join(tmp, 'isolate.txt');
    fs.writeFileSync(outputPath, '简体中文', 'utf-8');
    const logs: string[] = [];
    const results = await runEnabledPostProcessors(tmp, makeContext(outputPath).ctx, msg => logs.push(msg));
    expect(results).toHaveLength(4);
    expect(results.find(r => r.pluginId === 'boom')?.ok).toBe(false);
    expect(results.filter(r => r.pluginId !== 'boom').every(r => r.ok)).toBe(true);
    expect(logs.some(l => l.includes('boom') && l.includes('已隔离'))).toBe(true);
    expect(fs.readFileSync(outputPath, 'utf-8')).toBe('簡體中文');
    expect(fs.existsSync(`${outputPath}.sha256`)).toBe(true);

    // 安全模式一键禁用全部
    expect(disableAllPlugins(tmp).every(d => !d.enabled)).toBe(true);
  });

  test('示范插件不默认打进安装包且附安装说明', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
    expect(pkg.build.files).toContain('!plugins-examples/**/*');
    expect(fs.existsSync(path.join(EXAMPLES, 'README.md'))).toBe(true);
    expect(fs.readFileSync(path.join(EXAMPLES, 'README.md'), 'utf-8')).toContain('不默认启用');
  });
});
