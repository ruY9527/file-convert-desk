import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileConverter } from '../../src/converter';
import { buildPdfHtml } from '../../src/converter/pdf-styles';

const SAMPLES = path.join(__dirname, 'samples');
const converter = new FileConverter();

function read(name: string): string {
  return fs.readFileSync(path.join(SAMPLES, name), 'utf-8');
}

describe('Golden Tests：关键结构不变性与安全清洗', () => {
  let outDir: string;
  const timings: string[] = [];

  beforeAll(() => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-golden-'));
  });

  afterAll(() => {
    fs.rmSync(outDir, { recursive: true, force: true });
    timings.forEach(line => console.log(`[golden] ${line}`));
  });

  const measure = async <T>(name: string, task: () => Promise<T>): Promise<T> => {
    const started = Date.now();
    const result = await task();
    timings.push(`${name}: ${Date.now() - started}ms`);
    return result;
  };

  test('Markdown → HTML：标题层级、表格行列与代码块保持不变', async () => {
    const md = read('sample.md');
    const html = await measure('sample.md → html', async () => {
      const result = await converter.convert(path.join(SAMPLES, 'sample.md'), {
        targetFormat: 'html', outputDir: outDir, filename: 'sample-md-out'
      });
      expect(result.success).toBe(true);
      return fs.readFileSync(result.outputPath!, 'utf-8');
    });
    expect((html.match(/<h1/g) || []).length).toBeGreaterThanOrEqual(1);
    expect((html.match(/<h2/g) || []).length).toBeGreaterThanOrEqual(1);
    expect((html.match(/<h3/g) || []).length).toBeGreaterThanOrEqual(1);
    expect(html).toContain('<table');
    expect((html.match(/<tr/g) || []).length).toBeGreaterThanOrEqual(3);
    expect(html).toContain('<code');
    expect(html).toContain('你好');
  });

  test('HTML → Markdown：危险脚本/事件属性/协议被清洗且表格与实体保留', async () => {
    const md = await measure('sample.html → md', async () => {
      const result = await converter.convert(path.join(SAMPLES, 'sample.html'), {
        targetFormat: 'md', outputDir: outDir, filename: 'sample-html-out'
      });
      expect(result.success).toBe(true);
      return fs.readFileSync(result.outputPath!, 'utf-8');
    });
    expect(md).not.toContain('alert(');
    expect(md.toLowerCase()).not.toContain('onerror');
    expect(md.toLowerCase()).not.toContain('javascript:');
    expect(md).toContain('一级标题');
    expect(md).toContain('粗体');
    expect(md).toContain('张三');
    expect(md).toContain('https://example.com');
  });

  test('UTF-8 / GBK 文本转换后中文完整、不出现乱码', async () => {
    for (const name of ['sample.txt', 'sample.gbk.txt']) {
      const output = await measure(`${name} → md`, async () => {
        const result = await converter.convert(path.join(SAMPLES, name), {
          targetFormat: 'md', outputDir: outDir, filename: `${name}-out`
        });
        expect(result.success).toBe(true);
        return fs.readFileSync(result.outputPath!, 'utf-8');
      });
      expect(output).toContain('文件转换助手');
      expect(output).not.toContain('\ufffd');
      expect(output).toContain('第一段');
    }
  });

  test('CSV → XLSX / HTML：输出合法文件头与表格结构', async () => {
    const xlsx = await measure('sample.csv → xlsx', async () => {
      const result = await converter.convert(path.join(SAMPLES, 'sample.csv'), {
        targetFormat: 'xlsx', outputDir: outDir, filename: 'sample-csv-out'
      });
      expect(result.success).toBe(true);
      return fs.readFileSync(result.outputPath!);
    });
    expect(xlsx.subarray(0, 4).toString()).toBe('PK\u0003\u0004');

    const html = await measure('sample.csv → html', async () => {
      const result = await converter.convert(path.join(SAMPLES, 'sample.csv'), {
        targetFormat: 'html', outputDir: outDir, filename: 'sample-csv-html'
      });
      expect(result.success).toBe(true);
      return fs.readFileSync(result.outputPath!, 'utf-8');
    });
    expect(html).toContain('<table');
    expect(html).toContain('中文逗号');
    expect(html).toContain('跨行');
  });

  test('打印样式隔离：PDF HTML 使用浅色文档主题且不引入 UI 变量', () => {
    const html = buildPdfHtml('<h1>标题</h1><p>正文</p>');
    expect(html).toContain('@page');
    expect(html).toContain('color: #333');
    expect(html).not.toContain('--bg-canvas');
    expect(html).not.toContain('data-theme');
  });
});
