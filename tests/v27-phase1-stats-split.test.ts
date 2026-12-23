import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  countDocStats, exportStatsCsv, exportStatsMarkdown, DocStatsSummary
} from '../src/converter/doc-stats';
import {
  splitByHeading, splitByBudget, splitDocumentText, mergeDocumentsText,
  buildToc, sanitizeDocFilename, findAvailableOutputPath, splitDocumentFile,
  mergeDocumentFiles
} from '../src/converter/doc-split-merge';
import { htmlToPlainText } from '../src/converter/doc-text';

describe('v2.7 阶段 1：字数统计口径', () => {
  test('中英混排按 CJK 字符 + 英文词统计', () => {
    const stats = countDocStats('你好世界 Hello world, don\'t stop! 2026 年');
    expect(stats.cjkChars).toBe(5); // 你好世界 + 年
    expect(stats.englishWords).toBe(5); // Hello, world, don't, stop, 2026
    expect(stats.totalWordCount).toBe(10);
    expect(stats.totalCharsNoSpace).toBeGreaterThan(0);
    expect(stats.paragraphs).toBe(1);
    expect(stats.estimatedMinutes).toBe(1);
  });

  test('空段落不计入，预计阅读时长至少 1 分钟', () => {
    const stats = countDocStats('第一段\n\n\n\n第二段');
    expect(stats.paragraphs).toBe(2);
    expect(stats.estimatedMinutes).toBe(1);
    expect(countDocStats('   \n\n ').estimatedMinutes).toBe(0);
  });

  test('大篇幅按 300 中文字 / 200 英文词估算阅读时长', () => {
    const stats = countDocStats('中'.repeat(600) + '\n\n' + Array(400).fill('word').join(' '));
    expect(stats.estimatedMinutes).toBe(Math.ceil(600 / 300 + 400 / 200));
  });

  test('CSV 导出带 UTF-8 BOM 且正确转义逗号与引号', () => {
    const summary: DocStatsSummary = {
      items: [{
        filePath: '/tmp/a,b"c.md',
        fileName: 'a,b"c.md',
        stats: countDocStats('中文 hello')
      }],
      totals: countDocStats('中文 hello'),
      succeeded: 1,
      failed: 0
    };
    const csv = exportStatsCsv(summary);
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
    expect(csv).toContain('"a,b""c.md"');
    expect(csv).toContain('合计');
  });

  test('Markdown 清单含表头与合计行', () => {
    const md = exportStatsMarkdown({
      items: [{ filePath: '/x.md', fileName: 'x.md', stats: countDocStats('你好') }],
      totals: countDocStats('你好'),
      succeeded: 1,
      failed: 0
    });
    expect(md).toContain('| 文件名 |');
    expect(md).toContain('**合计**');
  });

  test('HTML 转纯文本保留段落换行', () => {
    const text = htmlToPlainText('<h1>标题</h1><p>第一段</p><p>第二段<br>续行</p>');
    expect(text).toContain('标题');
    expect(text.split('\n').filter(Boolean).length).toBeGreaterThanOrEqual(4);
  });
});

describe('v2.7 阶段 1：长文档拆分不破坏代码块', () => {
  const sample = [
    '前言说明',
    '',
    '# 第一章',
    '正文一',
    '```js',
    '# 这不是标题，是代码注释',
    'const x = 1;',
    '```',
    '## 第二节',
    '正文二',
    '# 第二章',
    '正文三'
  ].join('\n');

  test('按 H1 拆分：代码块内的 # 不产生新分片，前言保留为 00-前言', () => {
    const parts = splitByHeading(sample, 1, '.md');
    expect(parts.map(p => p.filename)).toEqual([
      '00-前言.md', '01-第一章.md', '02-第二章.md'
    ]);
    expect(parts[1].content).toContain('# 这不是标题，是代码注释');
    expect(parts[1].content).toContain('## 第二节');
    expect(parts[1].content).toContain('正文二');
    expect(parts[2].content).toContain('正文三');
  });

  test('按 H2 拆分：仅在 H1/H2 边界切分', () => {
    const parts = splitByHeading(sample, 2, '.md');
    expect(parts.length).toBe(4);
    expect(parts.some(p => p.title === '第二节')).toBe(true);
  });

  test('按字数拆分：绝不在围栏代码块内部硬截断', () => {
    const longCode = [
      '# 标题',
      '```ts',
      'const a = 1;',
      'const b = 2;',
      'const c = 3;',
      '```',
      '结尾段落'
    ].join('\n');
    const parts = splitByBudget(longCode, { kind: 'chars', maxChars: 200 }, '.md');
    const joined = parts.map(p => p.content).join('\n');
    expect(joined).toContain('```ts');
    expect(joined).toContain('```');
    for (const part of parts) {
      const fences = (part.content.match(/^```/gm) || []).length;
      expect(fences % 2).toBe(0);
    }
  });

  test('按段落数拆分为多个分片', () => {
    const text = Array.from({ length: 6 }, (_, i) => `段落 ${i + 1}`).join('\n\n');
    const parts = splitDocumentText(text, { kind: 'paragraphs', maxParagraphs: 2 }, '.txt');
    expect(parts.length).toBe(3);
    expect(parts[0].content).toContain('段落 1');
    expect(parts[2].content).toContain('段落 6');
  });

  test('文件名清洗移除非法字符', () => {
    expect(sanitizeDocFilename('a/b:c*d?e"f<g>h|i')).toBe('abcdefghi');
  });

  test('防覆盖：同名文件自动追加序号', () => {
    const candidate = path.join('/out', '01-引言.md');
    const existing = new Set([candidate]);
    expect(findAvailableOutputPath(candidate, p => existing.has(p)))
      .toBe(path.join('/out', '01-引言 (1).md'));
  });
});

describe('v2.7 阶段 1：多文档合并与 TOC', () => {
  test('合并支持文件名一级标题、分隔线与自动目录', () => {
    const merged = mergeDocumentsText(
      [{ name: 'a.md', content: '# A\n内容A' }, { name: 'b.md', content: '# B\n内容B' }],
      { filenameAsHeading: true, separator: 'hr', generateToc: true, title: '合集' }
    );
    expect(merged.startsWith('# 合集')).toBe(true);
    expect(merged).toContain('## 目录');
    expect(merged).toContain('1. a（a.md）');
    expect(merged).toContain('# a');
    expect(merged).toContain('# b');
    expect(merged).toContain('\n---\n');
  });

  test('分页符选项插入 pagebreak 标记', () => {
    const merged = mergeDocumentsText(
      [{ name: 'a.md', content: 'A' }, { name: 'b.md', content: 'B' }],
      { separator: 'pagebreak' }
    );
    expect(merged).toContain('<!-- pagebreak -->');
  });

  test('buildToc 按序生成目录', () => {
    expect(buildToc([{ title: '引言' }, { title: '正文' }])).toContain('2. 正文');
  });

  test('文件级拆合落盘且防覆盖', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v27-'));
    try {
      const src = path.join(dir, 'book.md');
      fs.writeFileSync(src, '# 第一章\n内容一\n\n# 第二章\n内容二', 'utf-8');
      const outDir = path.join(dir, 'parts');
      const first = await splitDocumentFile(src, outDir, { kind: 'heading', level: 1 });
      expect(first.length).toBe(2);
      expect(fs.existsSync(first[0])).toBe(true);
      // 再次拆分不覆盖已有文件
      const second = await splitDocumentFile(src, outDir, { kind: 'heading', level: 1 });
      expect(second[0]).not.toBe(first[0]);
      expect(fs.existsSync(second[0])).toBe(true);

      const merged = await mergeDocumentFiles(first, path.join(dir, 'merged.md'), { generateToc: true });
      expect(fs.readFileSync(merged, 'utf-8')).toContain('## 目录');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
