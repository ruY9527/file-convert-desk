import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { MAX_SCAN_FILES, scanFolder } from '../src/main/folder-scanner';

describe('文件夹递归扫描', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-scan-'));

  beforeAll(() => {
    fs.writeFileSync(path.join(root, 'a.md'), '# A');
    fs.writeFileSync(path.join(root, 'b.txt'), 'B');
    fs.writeFileSync(path.join(root, 'notes.doc'), '旧版文档');
    fs.writeFileSync(path.join(root, 'image.png'), 'fake image');

    const nested = path.join(root, 'nested');
    fs.mkdirSync(nested);
    fs.writeFileSync(path.join(nested, 'c.html'), '<p>C</p>');

    const hidden = path.join(root, '.hidden');
    fs.mkdirSync(hidden);
    fs.writeFileSync(path.join(hidden, 'secret.md'), '不应被扫描');

    const deps = path.join(root, 'node_modules');
    fs.mkdirSync(deps);
    fs.writeFileSync(path.join(deps, 'package.txt'), '不应被扫描');
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('递归收集受支持格式，跳过隐藏目录与依赖目录', () => {
    const result = scanFolder(root);
    const names = result.files.map(file => path.basename(file)).sort();

    expect(names).toEqual(['a.md', 'b.txt', 'c.html', 'image.png']);
    expect(result.ignoredCount).toBe(1); // 仅 notes.doc（v3.1 起 PNG 已成为可转换输入）
    expect(result.truncated).toBe(false);
  });

  test('传入单个文件时按单文件处理', () => {
    const file = path.join(root, 'a.md');
    expect(scanFolder(file).files).toEqual([file]);
    expect(scanFolder(path.join(root, 'image.png')).files).toEqual([path.join(root, 'image.png')]);
    expect(scanFolder(path.join(root, 'notes.doc')).ignoredCount).toBe(1);
  });

  test('不存在的路径返回空结果并计数', () => {
    const result = scanFolder(path.join(root, 'not-exist'));
    expect(result.files).toEqual([]);
    expect(result.ignoredCount).toBe(1);
  });

  test('超过上限时提前停止并标记 truncated', () => {
    const many = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-scan-many-'));
    for (let i = 0; i < MAX_SCAN_FILES + 10; i += 1) {
      fs.writeFileSync(path.join(many, `file-${i}.txt`), String(i));
    }

    const result = scanFolder(many);
    expect(result.files).toHaveLength(MAX_SCAN_FILES);
    expect(result.truncated).toBe(true);
    fs.rmSync(many, { recursive: true, force: true });
  });
});
