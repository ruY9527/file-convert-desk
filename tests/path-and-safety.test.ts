import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileConverter, detectFormat, getOutputPath } from '../src/converter';

describe('输出路径与防覆盖', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-path-'));
  const inputFile = path.join(tempDir, 'source.txt');

  beforeAll(() => {
    fs.writeFileSync(inputFile, '原始内容，不可被覆盖');
  });

  afterAll(() => {
    fs.readdirSync(tempDir).forEach(name => fs.unlinkSync(path.join(tempDir, name)));
    fs.rmdirSync(tempDir);
  });

  test('默认使用输入文件所在目录与源文件名', () => {
    expect(getOutputPath(inputFile, { targetFormat: 'md' }))
      .toBe(path.join(tempDir, 'source.md'));
  });

  test('outputDir 指定目录，filename 带扩展名时不重复追加', () => {
    expect(getOutputPath(inputFile, { targetFormat: 'md', outputDir: tempDir, filename: 'report.md' }))
      .toBe(path.join(tempDir, 'report.md'));
  });

  test('outputPath 为完整绝对路径时直接使用，不重复拼接目录', () => {
    const target = path.join(tempDir, 'custom-output.md');
    expect(getOutputPath(inputFile, { targetFormat: 'md', outputPath: target })).toBe(target);
  });

  test('outputPath 无扩展名时补齐目标扩展名', () => {
    expect(getOutputPath(inputFile, { targetFormat: 'html', outputPath: path.join(tempDir, 'page') }))
      .toBe(path.join(tempDir, 'page.html'));
  });

  test('目标路径与源路径相同时自动改名，避免覆盖', async () => {
    const outputPath = getOutputPath(inputFile, { targetFormat: 'txt', outputPath: inputFile });
    expect(outputPath).toBe(path.join(tempDir, 'source_converted.txt'));

    const result = await new FileConverter().convert(inputFile, {
      targetFormat: 'txt',
      outputPath: inputFile
    });

    expect(result.success).toBe(true);
    expect(fs.readFileSync(inputFile, 'utf-8')).toBe('原始内容，不可被覆盖');
    expect(fs.readFileSync(outputPath, 'utf-8')).toBe('原始内容，不可被覆盖');
  });

  test('旧版 .doc 被友好拒绝', () => {
    expect(() => detectFormat(path.join(tempDir, 'old.doc'))).toThrow(/暂不支持旧版 \.doc/);
  });
});
