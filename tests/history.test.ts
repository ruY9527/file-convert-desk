import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  HISTORY_MAX,
  HistoryEntry,
  addHistory,
  clearHistory,
  loadHistory,
  pruneHistory,
  removeHistory
} from '../src/main/history-store';

const makeEntry = (id: string, daysAgo: number): HistoryEntry => ({
  id,
  sourcePath: `/tmp/${id}.md`,
  sourceName: `${id}.md`,
  sourceFormat: 'md',
  targetFormat: 'pdf',
  status: 'success',
  createdAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString()
});

describe('历史记录过期清理', () => {
  test('30 天前的记录被清理，近期记录保留', () => {
    const entries = [makeEntry('old', 31), makeEntry('recent', 1)];
    const result = pruneHistory(entries);
    expect(result.map(entry => entry.id)).toEqual(['recent']);
  });

  test('最多保留最近 500 条', () => {
    const entries = Array.from({ length: HISTORY_MAX + 20 }, (_, index) =>
      makeEntry(`entry-${index}`, 20 - index / 100));
    const result = pruneHistory(entries);
    expect(result).toHaveLength(HISTORY_MAX);
    expect(result[0].id).toBe(`entry-${HISTORY_MAX + 19}`);
  });

  test('无效日期字段的记录被丢弃', () => {
    const invalid = { ...makeEntry('bad', 0), createdAt: 'not-a-date' };
    expect(pruneHistory([invalid])).toEqual([]);
  });
});

describe('历史记录本地读写', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-history-'));

  afterAll(() => {
    fs.readdirSync(tempDir).forEach(name => fs.unlinkSync(path.join(tempDir, name)));
    fs.rmdirSync(tempDir);
  });

  test('新增、删除与清空', () => {
    addHistory(tempDir, makeEntry('a', 0));
    addHistory(tempDir, makeEntry('b', 0));
    expect(loadHistory(tempDir).map(entry => entry.id)).toEqual(['b', 'a']);

    removeHistory(tempDir, 'b');
    expect(loadHistory(tempDir).map(entry => entry.id)).toEqual(['a']);

    clearHistory(tempDir);
    expect(loadHistory(tempDir)).toEqual([]);
  });

  test('损坏的 JSON 文件回退为空列表', () => {
    fs.writeFileSync(path.join(tempDir, 'history.json'), 'not json');
    expect(loadHistory(tempDir)).toEqual([]);
  });

  test('读取时自动清理过期记录', () => {
    fs.writeFileSync(path.join(tempDir, 'history.json'), JSON.stringify([
      makeEntry('old', 60),
      makeEntry('new', 2)
    ]));
    expect(loadHistory(tempDir).map(entry => entry.id)).toEqual(['new']);
  });
});
