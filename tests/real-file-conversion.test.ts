import * as fs from 'fs';
import * as path from 'path';
import { MarkdownConverter } from '../src/converter/markdown-converter';
import { HTMLConverter } from '../src/converter/html-converter';
import { TextConverter } from '../src/converter/text-converter';
import { FileConverter } from '../src/converter';

const fixturesDir = path.join(__dirname, 'fixtures');
const outputDir = path.join(__dirname, 'output');

if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

describe('真实文件转换测试', () => {
  const converter = new FileConverter();

  beforeAll(() => {
    // 确保测试文件存在
    if (!fs.existsSync(path.join(fixturesDir, 'test.md'))) {
      fs.writeFileSync(path.join(fixturesDir, 'test.md'), '# 文件转换助手测试文档\n\n## 简介\n\n这是一个测试文档。');
    }
    if (!fs.existsSync(path.join(fixturesDir, 'test.html'))) {
      fs.writeFileSync(path.join(fixturesDir, 'test.html'), '<!DOCTYPE html><html><body><h1>文件转换助手</h1></body></html>');
    }
    if (!fs.existsSync(path.join(fixturesDir, 'test.txt'))) {
      fs.writeFileSync(path.join(fixturesDir, 'test.txt'), '测试标题\n\n这是一个测试文档。');
    }
  });

  describe('Markdown 文件转换', () => {
    const testFile = path.join(fixturesDir, 'test.md');

    test('Markdown 转 HTML 文件', async () => {
      try {
        const result = await converter.convert(testFile, {
          targetFormat: 'html',
          outputDir: outputDir
        });

        console.log('Markdown 转 HTML 结果:', result);

        expect(result.success).toBe(true);
        expect(result.outputPath).toBeDefined();
        expect(fs.existsSync(result.outputPath!)).toBe(true);

        const content = fs.readFileSync(result.outputPath!, 'utf-8');
        expect(content).toContain('<!DOCTYPE html>');
        expect(content).toContain('测试');
      } catch (error) {
        console.error('转换错误:', error);
        throw error;
      }
    });

    test('Markdown 转 TXT 文件', async () => {
      const result = await converter.convert(testFile, {
        targetFormat: 'txt',
        outputDir: outputDir
      });

      expect(result.success).toBe(true);
      expect(fs.existsSync(result.outputPath!)).toBe(true);

      const content = fs.readFileSync(result.outputPath!, 'utf-8');
      expect(content).toContain('测试');
      expect(content).not.toContain('#');
    });

    test('Markdown 转 DOCX 文件', async () => {
      const result = await converter.convert(testFile, {
        targetFormat: 'docx',
        outputDir: outputDir
      });

      expect(result.success).toBe(true);
      expect(fs.existsSync(result.outputPath!)).toBe(true);

      const stats = fs.statSync(result.outputPath!);
      expect(stats.size).toBeGreaterThan(0);
    });
  });

  describe('HTML 文件转换', () => {
    const testFile = path.join(fixturesDir, 'test.html');

    test('HTML 转 Markdown 文件', async () => {
      const result = await converter.convert(testFile, {
        targetFormat: 'md',
        outputDir: outputDir
      });

      expect(result.success).toBe(true);
      expect(fs.existsSync(result.outputPath!)).toBe(true);

      const content = fs.readFileSync(result.outputPath!, 'utf-8');
      expect(content).toContain('测试');
    });

    test('HTML 转 TXT 文件', async () => {
      const result = await converter.convert(testFile, {
        targetFormat: 'txt',
        outputDir: outputDir
      });

      expect(result.success).toBe(true);
      expect(fs.existsSync(result.outputPath!)).toBe(true);

      const content = fs.readFileSync(result.outputPath!, 'utf-8');
      expect(content).toContain('测试');
      expect(content).not.toContain('<h1>');
    });

    test('HTML 转 PDF 文件（Node 环境无渲染器时明确报错）', async () => {
      const result = await converter.convert(testFile, {
        targetFormat: 'pdf',
        outputDir: outputDir,
        pageSize: 'A4',
        margins: 'normal'
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('桌面应用');
    });

    test('注入渲染器后输出真实 PDF（校验 %PDF- 文件头）', async () => {
      const pdfConverter = new FileConverter(async (html: string) => {
        expect(html).toContain('@page');
        return Buffer.from('%PDF-1.4\n%%EOF');
      });
      const result = await pdfConverter.convert(testFile, {
        targetFormat: 'pdf',
        outputDir: outputDir
      });

      expect(result.success).toBe(true);
      expect(fs.readFileSync(result.outputPath!).subarray(0, 5).toString()).toBe('%PDF-');
    });
  });

  describe('TXT 文件转换', () => {
    const testFile = path.join(fixturesDir, 'test.txt');

    test('TXT 转 HTML 文件', async () => {
      const result = await converter.convert(testFile, {
        targetFormat: 'html',
        outputDir: outputDir
      });

      expect(result.success).toBe(true);
      expect(fs.existsSync(result.outputPath!)).toBe(true);

      const content = fs.readFileSync(result.outputPath!, 'utf-8');
      expect(content).toContain('<!DOCTYPE html>');
      expect(content).toContain('测试');
    });

    test('TXT 转 Markdown 文件', async () => {
      const result = await converter.convert(testFile, {
        targetFormat: 'md',
        outputDir: outputDir
      });

      expect(result.success).toBe(true);
      expect(fs.existsSync(result.outputPath!)).toBe(true);

      const content = fs.readFileSync(result.outputPath!, 'utf-8');
      expect(content).toContain('测试');
    });

    test('TXT 转 DOCX 文件', async () => {
      const result = await converter.convert(testFile, {
        targetFormat: 'docx',
        outputDir: outputDir
      });

      expect(result.success).toBe(true);
      expect(fs.existsSync(result.outputPath!)).toBe(true);

      const stats = fs.statSync(result.outputPath!);
      expect(stats.size).toBeGreaterThan(0);
    });
  });

  describe('批量转换测试', () => {
    test('多个文件批量转换', async () => {
      const files = [
        path.join(fixturesDir, 'test.md'),
        path.join(fixturesDir, 'test.html'),
        path.join(fixturesDir, 'test.txt')
      ];

      const results = [];

      for (const file of files) {
        if (fs.existsSync(file)) {
          const result = await converter.convert(file, {
            targetFormat: 'html',
            outputDir: outputDir
          });
          results.push(result);
        }
      }

      expect(results.length).toBeGreaterThan(0);
      results.forEach(result => {
        expect(result.success).toBe(true);
      });
    });
  });

  describe('错误处理测试', () => {
    test('不存在的文件应返回错误', async () => {
      const result = await converter.convert('/nonexistent/file.pdf', {
        targetFormat: 'txt',
        outputDir: outputDir
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    test('未知扩展名按纯文本兜底处理', async () => {
      const testFile = path.join(fixturesDir, 'test.xyz');
      fs.writeFileSync(testFile, 'test content');

      const result = await converter.convert(testFile, {
        targetFormat: 'txt',
        outputDir: outputDir
      });

      fs.unlinkSync(testFile);

      expect(result.success).toBe(true);
    });
  });

  describe('转换进度回调测试', () => {
    test('应调用进度回调', async () => {
      const testFile = path.join(fixturesDir, 'test.md');
      const progressCalls: any[] = [];

      const result = await converter.convert(testFile, {
        targetFormat: 'html',
        outputDir: outputDir
      }, (progress) => {
        progressCalls.push(progress);
      });

      expect(result.success).toBe(true);
      expect(progressCalls.length).toBeGreaterThan(0);
      expect(progressCalls[0].status).toBe('reading');
      expect(progressCalls[progressCalls.length - 1].status).toBe('completed');
    });
  });
});

afterAll(() => {
  if (fs.existsSync(outputDir)) {
    const files = fs.readdirSync(outputDir);
    for (const file of files) {
      fs.unlinkSync(path.join(outputDir, file));
    }
    fs.rmdirSync(outputDir);
  }
});
