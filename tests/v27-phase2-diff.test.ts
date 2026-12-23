import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { computeLineDiff, diffDocuments, renderDiffReportHtml } from '../src/converter/doc-diff';

describe('v2.7 阶段 2：文档差异对比逻辑', () => {
  test('行级增删改统计准确', () => {
    const left = '第一行\n第二行旧\n第三行\n第四行';
    const right = '第一行\n第二行新\n第三行\n新增行\n第四行';
    const result = computeLineDiff(left, right, { ignoreTrim: false });
    expect(result.truncated).toBe(false);
    expect(result.summary.unchangedLines).toBe(3);
    expect(result.summary.modifiedLines).toBe(1);
    expect(result.summary.addedLines).toBe(1);
    const modified = result.lines.find(l => l.type === 'modified');
    expect(modified?.leftText).toBe('第二行旧');
    expect(modified?.rightText).toBe('第二行新');
    expect(modified?.segments?.some(s => s.removed)).toBe(true);
    expect(modified?.segments?.some(s => s.added)).toBe(true);
  });

  test('忽略首尾空白 / 忽略空行 / 忽略大小写开关生效', () => {
    const left = 'Hello World\n\n第二行';
    const right = '  hello world  \n第二行';
    const strict = computeLineDiff(left, right, { ignoreTrim: false, ignoreBlankLines: false, ignoreCase: false });
    expect(strict.summary.modifiedLines + strict.summary.removedLines + strict.summary.addedLines).toBeGreaterThan(0);

    const relaxed = computeLineDiff(left, right, { ignoreTrim: true, ignoreBlankLines: true, ignoreCase: true });
    expect(relaxed.summary.unchangedLines).toBe(2);
    expect(relaxed.summary.modifiedLines + relaxed.summary.removedLines + relaxed.summary.addedLines).toBe(0);
  });

  test('词级差异片段正确切分', () => {
    const result = computeLineDiff('the quick brown fox', 'the quick red fox');
    const mod = result.lines.find(l => l.type === 'modified');
    expect(mod?.segments?.find(s => s.removed)?.value).toContain('brown');
    expect(mod?.segments?.find(s => s.added)?.value).toContain('red');
    expect(mod?.segments?.filter(s => !s.added && !s.removed).map(s => s.value).join('')).toBe('the quick  fox');
  });

  test('超过 20,000 行触发性能保护提示', () => {
    const big = Array.from({ length: 20001 }, (_, i) => `line ${i}`).join('\n');
    const result = computeLineDiff(big, big);
    expect(result.truncated).toBe(true);
    expect(result.warning).toContain('20,000');
    expect(result.lines).toHaveLength(0);
  });

  test('跨格式文件对比（MD vs TXT）', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v27diff-'));
    try {
      const a = path.join(dir, 'v1.md');
      const b = path.join(dir, 'v2.txt');
      fs.writeFileSync(a, '# 合同\n第一条 甲方\n第二条 乙方', 'utf-8');
      fs.writeFileSync(b, '# 合同\n第一条 甲方（修订）\n第二条 乙方', 'utf-8');
      const result = await diffDocuments(a, b);
      expect(result.summary.modifiedLines).toBe(1);
      expect(result.summary.unchangedLines).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('HTML 差异报告含浅色打印样式与增删高亮', () => {
    const result = computeLineDiff('旧', '新');
    const html = renderDiffReportHtml(result, 'old.md', 'new.md');
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('@media print');
    expect(html).toContain('diff-add-word');
    expect(html).toContain('old.md');
  });
});
