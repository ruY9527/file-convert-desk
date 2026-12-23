import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import {
  MAX_ZIP_ENTRIES, MAX_ZIP_UNCOMPRESSED_BYTES,
  isSafeZipEntry, shouldSkipZipEntry, inspectZip, createZipTempDir, cleanupZipTempDir
} from '../src/main/archive-service';
import {
  HISTORY_MAX, HistoryEntry, pruneHistory, migrateHistory,
  updateHistoryMeta, exportHistory, addHistory, loadHistory
} from '../src/main/history-store';

const makeEntry = (id: string, daysAgo: number, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  sourcePath: `/tmp/${id}.md`,
  sourceName: `${id}.md`,
  sourceFormat: 'md',
  targetFormat: 'pdf',
  status: 'success',
  createdAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString(),
  ...extra
});

describe('Zip Slip 与条目过滤', () => {
  const tempDir = path.join(os.tmpdir(), 'fcd-zip-test-safe');

  test('校验 path.resolve 前缀，拒绝 ../ 与绝对路径', () => {
    expect(isSafeZipEntry('docs/a.md', tempDir)).toBe(true);
    expect(isSafeZipEntry('../escape.md', tempDir)).toBe(false);
    expect(isSafeZipEntry('a/../../escape.md', tempDir)).toBe(false);
    expect(isSafeZipEntry('/etc/passwd', tempDir)).toBe(false);
    expect(isSafeZipEntry('C:/Windows/x.md', tempDir)).toBe(false);
    expect(isSafeZipEntry('..\\escape.md', tempDir)).toBe(false);
  });

  test('跳过目录、__MACOSX/ 与隐藏文件', () => {
    expect(shouldSkipZipEntry('__MACOSX/._a.md', false)).toBe(true);
    expect(shouldSkipZipEntry('docs/.DS_Store', false)).toBe(true);
    expect(shouldSkipZipEntry('~$temp.md', false)).toBe(true);
    expect(shouldSkipZipEntry('docs/', true)).toBe(true);
    expect(shouldSkipZipEntry('docs/a.md', false)).toBe(false);
  });

  test('上限常量符合规划', () => {
    expect(MAX_ZIP_ENTRIES).toBe(200);
    expect(MAX_ZIP_UNCOMPRESSED_BYTES).toBe(500 * 1024 * 1024);
  });
});

describe('安全解压与临时目录清理', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v28-zip-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  test('正常压缩包解压受支持文件并跳过噪声，退出清理临时目录', async () => {
    const zip = new JSZip();
    zip.file('doc/a.md', '# Hello');
    zip.file('doc/b.txt', 'world');
    zip.file('__MACOSX/._a.md', 'junk');
    zip.file('doc/.DS_Store', 'junk');
    zip.file('doc/image.bin', 'unsupported');
    const zipPath = path.join(dir, 'sample.zip');
    fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));

    const tempDir = createZipTempDir();
    const result = await inspectZip(zipPath, tempDir);
    expect(result.files.map(f => f.entryName)).toEqual(['doc/a.md', 'doc/b.txt']);
    // JSZip 会为 doc/ 与 __MACOSX/ 生成隐式目录条目，连同噪声文件共 4 个被跳过
    expect(result.skippedCount).toBe(4);
    expect(result.unsupportedCount).toBe(1);
    expect(result.truncated).toBe(false);
    expect(fs.existsSync(result.files[0].absPath)).toBe(true);
    cleanupZipTempDir(tempDir);
    expect(fs.existsSync(tempDir)).toBe(false);
  });

  test('含 ../ 路径穿越条目的压缩包被拦截且不落盘越界', async () => {
    const zip = new JSZip();
    zip.file('../escape.md', 'evil');
    zip.file('safe.md', 'ok');
    const zipPath = path.join(dir, 'evil.zip');
    fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));

    const tempDir = createZipTempDir();
    const result = await inspectZip(zipPath, tempDir);
    expect(result.files.map(f => f.entryName)).toEqual(['safe.md']);
    expect(result.warnings.some(w => w.includes('escape.md'))).toBe(true);
    expect(fs.existsSync(path.join(path.dirname(tempDir), 'escape.md'))).toBe(false);
    cleanupZipTempDir(tempDir);
  });

  test('仅允许清理 fcd-zip- 前缀的临时目录', () => {
    const unsafe = path.join(dir, 'important-folder');
    fs.mkdirSync(unsafe);
    fs.writeFileSync(path.join(unsafe, 'data.txt'), 'keep');
    cleanupZipTempDir(unsafe);
    expect(fs.existsSync(path.join(unsafe, 'data.txt'))).toBe(true);
  });
});

describe('星标收藏记录免清理 + 元数据与导出', () => {
  test('过期与超量裁剪均保留 starred 记录', () => {
    const starredOld = makeEntry('starred-old', 120, { starred: true });
    const entries = [starredOld, makeEntry('normal-old', 120), makeEntry('recent', 1)];
    const result = pruneHistory(entries);
    expect(result.map(e => e.id)).toContain('starred-old');
    expect(result.map(e => e.id)).not.toContain('normal-old');

    const many = Array.from({ length: HISTORY_MAX + 10 }, (_, i) =>
      makeEntry(`s-${i}`, 1, { starred: i < 5 }));
    const pruned = pruneHistory(many);
    expect(pruned.filter(e => e.starred)).toHaveLength(5);
    // 收藏记录豁免 500 条上限，故为 500 条常规 + 5 条收藏
    expect(pruned.length).toBe(HISTORY_MAX + 5);
  });

  test('旧记录迁移默认补齐 starred/tags/note', () => {
    const migrated = migrateHistory([makeEntry('legacy', 1)]);
    expect(migrated[0].starred).toBe(false);
    expect(migrated[0].tags).toEqual([]);
    expect(migrated[0].note).toBe('');
  });

  test('更新元数据与 CSV UTF-8 BOM / JSON 导出', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v28-hist-'));
    try {
      addHistory(dir, makeEntry('a', 0));
      const updated = updateHistoryMeta(dir, 'a', {
        starred: true, tags: ['合同', '重要', '合同'], note: '备注,含逗号'
      });
      expect(updated[0].starred).toBe(true);
      expect(updated[0].tags).toEqual(['合同', '重要']);
      expect(updated[0].note).toBe('备注,含逗号');
      expect(loadHistory(dir)[0].starred).toBe(true);

      const csv = exportHistory(dir, 'csv').content;
      expect(csv.charCodeAt(0)).toBe(0xFEFF);
      expect(csv).toContain('"合同; 重要"');
      expect(csv).toContain('"备注,含逗号"');
      const json = JSON.parse(exportHistory(dir, 'json').content);
      expect(json.entries[0].starred).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
