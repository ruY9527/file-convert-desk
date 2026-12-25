import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { diffStructuredFiles, formatDataDiffMarkdown } from '../src/converter/data-diff';
import { cleanTextContent } from '../src/converter/text-cleaner';

describe('v4.9 Phase 2: Semantic Data Diff & Text Cleaner', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v49-p2-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('diffStructuredFiles 忽略 JSON 键顺序并精确检出 added/removed/changed', () => {
    const left = path.join(tmpDir, 'a.json');
    const right = path.join(tmpDir, 'b.json');
    fs.writeFileSync(left, JSON.stringify({ b: 2, a: 1, old: true, user: { role: 'viewer' } }), 'utf-8');
    fs.writeFileSync(right, JSON.stringify({ a: 1, b: 2, fresh: 'yes', user: { role: 'editor' } }), 'utf-8');

    const res = diffStructuredFiles(left, right);
    expect(res.addedCount).toBe(1);
    expect(res.removedCount).toBe(1);
    expect(res.changedCount).toBe(1);
    expect(res.entries.find(e => e.path === 'user.role')?.after).toBe('editor');
    expect(formatDataDiffMarkdown(res)).toContain('user.role');
  });

  test('cleanTextContent 支持合并断行、去重、去空行、标点规范与排序', () => {
    const dirty = '  Hello\nworld.  \n\n  foo  \nfoo\n';
    const res = cleanTextContent(dirty, {
      mergeWrappedLines: true,
      removeEmptyLines: true,
      deduplicateLines: true,
      trimLines: true
    });
    expect(res.output).toBe('Hello world.\nfoo');
    expect(res.removedLines).toBeGreaterThan(0);

    const punct = cleanTextContent('你好，世界！', { normalizePunctuation: 'halfwidth' });
    expect(punct.output).toBe('你好,世界!');
  });
});
