import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  MAX_DEDUPE_FILES,
  buildDedupeCsv,
  buildSha256Sums,
  computeFileSha256,
  exportDedupeReport,
  findDuplicateFiles,
  formatDedupeBytes,
  scanDedupeFiles,
  trashDuplicateFiles
} from '../src/converter/file-dedupe';
import {
  RENAME_TMP_PREFIX,
  applyRenameRule,
  executeBatchRename,
  expandRenamePlaceholders,
  formatRenameDate,
  loadRenameHistory,
  performTwoPhaseRename,
  previewBatchRename,
  saveRenameHistory,
  undoBatchRename,
  validateNewBaseName
} from '../src/converter/batch-rename';
import { translate } from '../src/i18n';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v37p2-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); jest.restoreAllMocks(); });

function write(root: string, rel: string, content: string): string {
  const target = path.join(root, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf-8');
  return target;
}

describe('v3.7 阶段 2：SHA-256 查重存证', () => {
  test('scanDedupeFiles 递归扫描、忽略隐藏与系统目录、支持 maxFiles 上限', () => {
    const dir = path.join(tmp, 'scan');
    const a = write(dir, 'a.txt', 'duplicate-payload-01');
    write(dir, 'sub/b.txt', 'duplicate-payload-01');
    write(dir, 'c.txt', 'unique-payload-00001');
    write(dir, '.hidden.txt', 'duplicate-payload-01');
    write(dir, 'node_modules/pkg/d.txt', 'duplicate-payload-01');
    write(dir, 'Thumbs.db', 'thumb');

    const scan = scanDedupeFiles(dir);
    const names = scan.files.map(f => path.relative(dir, f.path).split(path.sep).join('/')).sort();
    expect(names).toContain('a.txt');
    expect(names).toContain('sub/b.txt');
    expect(names).toContain('c.txt');
    expect(names.some(n => n.includes('.hidden'))).toBe(false);
    expect(names.some(n => n.includes('node_modules'))).toBe(false);
    expect(names.some(n => n.toLowerCase().includes('thumbs.db'))).toBe(false);
    expect(scan.ignoredCount).toBeGreaterThanOrEqual(2);
    expect(scan.truncated).toBe(false);

    const flat = scanDedupeFiles(dir, { recursive: false });
    const flatNames = flat.files.map(f => path.relative(dir, f.path).split(path.sep).join('/'));
    expect(flatNames).toContain('a.txt');
    expect(flatNames).not.toContain('sub/b.txt');

    const limited = scanDedupeFiles(dir, { maxFiles: 2 });
    expect(limited.files.length).toBe(2);
    expect(limited.truncated).toBe(true);
    expect(MAX_DEDUPE_FILES).toBeGreaterThan(0);
    expect(a).toBeTruthy();
  });

  test('scanDedupeFiles 对不存在目录 / 非目录给出中文错误', () => {
    expect(() => scanDedupeFiles('')).toThrow(/请选择要扫描的文件夹/);
    expect(() => scanDedupeFiles(path.join(tmp, 'nope'))).toThrow(/找不到文件夹/);
    const file = write(tmp, 'single.txt', 'x');
    expect(() => scanDedupeFiles(file)).toThrow(/仅支持扫描文件夹/);
  });

  test('computeFileSha256 流式哈希与标准 SHA-256 一致', async () => {
    const file = write(tmp, 'hello.txt', 'hello');
    const hash = await computeFileSha256(file);
    expect(hash).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });

  test('findDuplicateFiles 按大小分桶后仅对候选桶流式哈希并准确分组', async () => {
    const dir = path.join(tmp, 'dup');
    // 同大小（20 字节）：a、b 内容相同，c 内容不同；d 大小独一（4 字节）；空文件不参与
    const a = write(dir, 'a.txt', 'duplicate-payload-01');
    const b = write(dir, 'sub/b.txt', 'duplicate-payload-01');
    const c = write(dir, 'c.txt', 'unique-payload-00001');
    write(dir, 'd.txt', 'tiny');
    write(dir, 'empty1.txt', '');
    write(dir, 'empty2.txt', '');

    const report = await findDuplicateFiles(dir);
    expect(report.scannedFiles).toBe(6);
    expect(report.sizeBucketCount).toBe(1); // 只有 20 字节桶有 3 个文件
    expect(report.hashedFiles).toBe(3); // 仅候选桶内的 a、b、c 被哈希
    expect(report.duplicateGroups).toHaveLength(1);
    const group = report.duplicateGroups[0];
    expect(group.hash).toHaveLength(64);
    expect(group.size).toBe(20);
    expect(group.files.map(f => f.path).sort()).toEqual([a, b].sort());
    expect(group.reclaimableBytes).toBe(20);
    expect(report.duplicateFileCount).toBe(2);
    expect(report.reclaimableBytes).toBe(20);
    expect(report.truncated).toBe(false);
    expect(report.scannedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(c).toBeTruthy();
  });

  test('findDuplicateFiles 无重复时返回空分组', async () => {
    const dir = path.join(tmp, 'nodup');
    write(dir, 'a.txt', 'alpha');
    write(dir, 'b.txt', 'beta');
    const report = await findDuplicateFiles(dir);
    expect(report.duplicateGroups).toEqual([]);
    expect(report.duplicateFileCount).toBe(0);
    expect(report.reclaimableBytes).toBe(0);
    expect(buildSha256Sums(report)).toBe('');
  });

  test('导出 sha256sum 兼容清单与 CSV 报告（含 BOM、逗号转义）', async () => {
    const dir = path.join(tmp, 'export');
    const a = write(dir, 'dup,one.txt', 'same-content-payload');
    const b = write(dir, 'dup two.txt', 'same-content-payload');
    const report = await findDuplicateFiles(dir);
    expect(report.duplicateGroups).toHaveLength(1);

    const sums = buildSha256Sums(report);
    const lines = sums.trimEnd().split('\n');
    expect(lines).toHaveLength(2);
    expect(new Set(lines)).toEqual(new Set([
      `${report.duplicateGroups[0].hash}  ${a}`,
      `${report.duplicateGroups[0].hash}  ${b}`
    ]));
    expect(sums.endsWith('\n')).toBe(true);

    const csv = buildDedupeCsv(report);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const rows = csv.slice(1).trimEnd().split('\r\n');
    expect(rows[0]).toBe('group,hash,sizeBytes,sizeHuman,fileName,filePath,modifiedAt');
    expect(rows).toHaveLength(3);
    expect(rows.slice(1).some(row => row.includes('"dup,one.txt"'))).toBe(true);
    expect(rows.slice(1).some(row => row.includes('dup two.txt'))).toBe(true);
    // 路径含反斜杠（Windows）时加引号转义或不加均可，但必须是合法 CSV 单元格

    const sumsPath = path.join(tmp, 'out', 'sha256sums.txt');
    const csvPath = path.join(tmp, 'out2', 'duplicates.csv');
    const written = exportDedupeReport(report, { sumsPath, csvPath });
    expect(written).toEqual([sumsPath, csvPath]);
    expect(fs.readFileSync(sumsPath, 'utf-8')).toBe(sums);
    expect(fs.readFileSync(csvPath, 'utf-8')).toBe(csv);
    expect(() => exportDedupeReport(report, {})).toThrow(/至少指定一个导出路径/);
    expect(() => exportDedupeReport(null as never, { csvPath })).toThrow(/缺少查重结果/);
  });

  test('formatDedupeBytes 输出人类可读单位', () => {
    expect(formatDedupeBytes(0)).toBe('0 B');
    expect(formatDedupeBytes(512)).toBe('512 B');
    expect(formatDedupeBytes(2048)).toBe('2.00 KB');
    expect(formatDedupeBytes(5 * 1024 * 1024)).toBe('5.00 MB');
  });

  test('trashDuplicateFiles 仅通过注入的回收站处理函数清理，严格校验路径边界', async () => {
    const dir = path.join(tmp, 'trash');
    const insideDup = write(dir, 'copy.txt', 'dup');
    const insideOther = write(dir, 'other.txt', 'other');
    const outside = write(tmp, 'outside.txt', 'secret');
    const subDir = path.join(dir, 'folder');
    fs.mkdirSync(subDir);
    const trashed: string[] = [];
    const trash = async (p: string) => { trashed.push(p); };

    const result = await trashDuplicateFiles([
      insideDup,
      insideDup, // 重复入参只处理一次
      outside,
      path.join(dir, '..', 'outside.txt'),
      subDir,
      path.join(dir, 'missing.txt'),
      insideOther
    ], { rootDir: dir, trash, allowedPaths: [insideDup, outside] });

    expect(result.trashed).toEqual([insideDup]);
    expect(trashed).toEqual([insideDup]);
    const reasons = result.skipped.map(s => s.reason).join('|');
    expect(reasons).toContain('路径不在扫描目录内');
    expect(reasons).toContain('只能将文件移入回收站');
    expect(reasons).toContain('文件不存在或已被移动');
    expect(reasons).toContain('不在查重清单中');
    expect(result.skipped.find(s => s.path === insideOther)?.reason).toBe('该文件不在查重清单中，已拒绝移入回收站');

    // 回收站处理失败时记录 failed，不抛异常中断其它文件
    const failed = await trashDuplicateFiles([insideDup], {
      rootDir: dir,
      trash: async () => { throw new Error('回收站不可用'); }
    });
    expect(failed.failed).toHaveLength(1);
    expect(failed.failed[0].error).toBe('回收站不可用');
    expect(failed.trashed).toEqual([]);

    await expect(trashDuplicateFiles([insideDup], { rootDir: dir, trash: null as never }))
      .rejects.toThrow(/缺少回收站处理函数/);
    await expect(trashDuplicateFiles([insideDup], { rootDir: path.join(tmp, 'ghost'), trash }))
      .rejects.toThrow(/找不到文件夹/);
  });

  test('安全红线：file-dedupe.ts 不含任何硬删除调用，IPC 层通过 shell.trashItem 移入回收站', () => {
    const src = read('src/converter/file-dedupe.ts');
    expect(src).not.toMatch(/fs\.(unlink|unlinkSync|rm|rmSync|rmdir|rmdirSync)\s*\(/);
    expect(src).not.toContain('unlinkSync');
    expect(src).not.toContain('rmSync');
    const ipc = read('src/main/ipc/convert-ipc.ts');
    expect(ipc).toContain("ipcMain.handle('file-dedupe-scan'");
    expect(ipc).toContain("ipcMain.handle('file-dedupe-export'");
    expect(ipc).toContain("ipcMain.handle('file-dedupe-trash'");
    expect(ipc).toContain('shell.trashItem(filePath)');
    // 查重 IPC 段内不含任何硬删除调用
    const section = ipc.slice(ipc.indexOf("ipcMain.handle('file-dedupe-scan'"), ipc.indexOf("ipcMain.handle('batch-rename-preview'"));
    expect(section).not.toMatch(/unlink|rmSync/);
    expect(section).toContain('shell.trashItem(filePath)');
  });
});

describe('v3.7 阶段 2：安全批量重命名', () => {
  test('applyRenameRule 按顺序应用查找替换、前后缀、大小写与占位符', () => {
    // 字面量查找替换默认忽略大小写
    expect(applyRenameRule('Report_Final', { find: 'final', replace: 'draft' }, { index: 1, date: '2026-12-25' }))
      .toBe('Report_draft');
    // 区分大小写时不匹配
    expect(applyRenameRule('Report_Final', { find: 'final', replace: 'draft', caseSensitive: true }, { index: 1, date: '2026-12-25' }))
      .toBe('Report_Final');
    // 普通替换中的 $ 按字面量处理
    expect(applyRenameRule('price', { find: 'price', replace: '$1-dollar' }, { index: 1, date: '2026-12-25' }))
      .toBe('$1-dollar');
    // 正则替换支持捕获组
    expect(applyRenameRule('img12', { find: '(\\d+)', replace: '#$1', useRegex: true }, { index: 1, date: '2026-12-25' }))
      .toBe('img#12');
    // 前缀后缀 + 大小写 + 占位符（占位符最后展开，大小写转换不破坏占位符）
    expect(applyRenameRule('my report', {
      prefix: '{date}_', suffix: '_{index:03d}', caseMode: 'title'
    }, { index: 7, date: '2026-12-25' })).toBe('2026-12-25_My Report_007');
    expect(applyRenameRule('doc', { prefix: '{date}-', suffix: '-{index:03d}-{index}' }, { index: 7, date: '2026-12-25' }))
      .toBe('2026-12-25-doc-007-7');
    expect(applyRenameRule('Doc', { caseMode: 'upper' }, { index: 1, date: '2026-12-25' })).toBe('DOC');
    expect(applyRenameRule('Doc', { caseMode: 'lower' }, { index: 1, date: '2026-12-25' })).toBe('doc');
    expect(applyRenameRule('doc', { caseMode: 'title' }, { index: 1, date: '2026-12-25' })).toBe('Doc');
  });

  test('expandRenamePlaceholders 支持 {index}、{index:03d} 与 {date}', () => {
    expect(expandRenamePlaceholders('{index}-{index:04d}-{date}', { index: 12, date: '2026-01-02' }))
      .toBe('12-0012-2026-01-02');
    expect(expandRenamePlaceholders('{INDEX:3d}_{Date}', { index: 5, date: '2026-01-02' }))
      .toBe('005_2026-01-02');
    expect(formatRenameDate(new Date(2026, 11, 25))).toBe('2026-12-25');
  });

  test('validateNewBaseName 拒绝空名、非法字符、尾随点/空格、超长与不可用片段', () => {
    expect(validateNewBaseName('report-2026')).toBeNull();
    expect(validateNewBaseName('')).toMatch(/为空/);
    expect(validateNewBaseName('   ')).toMatch(/为空/);
    for (const ch of ['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
      expect(validateNewBaseName(`a${ch}b`)).toMatch(/非法字符/);
    }
    expect(validateNewBaseName('name.')).toMatch(/不能以空格或点结尾/);
    expect(validateNewBaseName('name ')).toMatch(/不能以空格或点结尾/);
    expect(validateNewBaseName('a'.repeat(101))).toMatch(/过长/);
    expect(validateNewBaseName('a..b')).toMatch(/不可用片段/);
  });

  test('previewBatchRename 生成 Dry-Run 预览并检测批内重名与目标已存在', () => {
    const dir = path.join(tmp, 'preview');
    const a = write(dir, 'alpha.txt', 'A');
    const b = write(dir, 'beta.txt', 'B');
    write(dir, 'existing.txt', 'E');

    // 正常预览（不改动文件）
    const normal = previewBatchRename({ files: [a, b], rule: { prefix: 'pre-' } });
    expect(normal.totalCount).toBe(2);
    expect(normal.readyCount).toBe(2);
    expect(normal.errorCount).toBe(0);
    expect(normal.canApply).toBe(true);
    expect(normal.items[0]).toMatchObject({ originalName: 'alpha.txt', newName: 'pre-alpha.txt', status: 'ready' });
    expect(normal.items[1]).toMatchObject({ originalName: 'beta.txt', newName: 'pre-beta.txt', status: 'ready' });
    expect(fs.existsSync(a)).toBe(true);
    expect(fs.existsSync(path.join(dir, 'pre-alpha.txt'))).toBe(false);

    // 占位符与日期序号
    const indexed = previewBatchRename({
      files: [a, b], today: '2026-12-25',
      rule: { prefix: '{date}_', suffix: '_{index:02d}', indexStart: 3, indexStep: 2 }
    });
    expect(indexed.items.map(i => i.newName)).toEqual(['2026-12-25_alpha_03.txt', '2026-12-25_beta_05.txt']);

    // 无变化
    const unchanged = previewBatchRename({ files: [a, b], rule: { find: 'zzz', replace: 'yyy' } });
    expect(unchanged.unchangedCount).toBe(2);
    expect(unchanged.readyCount).toBe(0);
    expect(unchanged.canApply).toBe(false);

    // 批内目标重名
    const collide = previewBatchRename({ files: [a, b], rule: { find: '.*', replace: 'same', useRegex: true } });
    expect(collide.errorCount).toBe(2);
    expect(collide.hasConflicts).toBe(true);
    expect(collide.canApply).toBe(false);
    expect(collide.items.every(i => /目标名称重复/.test(i.error || ''))).toBe(true);

    // 目标文件已存在（不在批次中）
    const occupied = previewBatchRename({ files: [a], rule: { find: 'alpha', replace: 'existing' } });
    expect(occupied.items[0].status).toBe('error');
    expect(occupied.items[0].error).toBe('目标文件已存在');
    expect(occupied.canApply).toBe(false);

    // 目标被批次中未改名的文件占用
    const occupiedByBatch = previewBatchRename({ files: [a, b], rule: { find: 'alpha', replace: 'beta' } });
    const alphaItem = occupiedByBatch.items.find(i => i.originalName === 'alpha.txt')!;
    expect(alphaItem.status).toBe('error');
    expect(alphaItem.error).toMatch(/未改名的文件重名/);
    expect(occupiedByBatch.canApply).toBe(false);
  });

  test('previewBatchRename 校验正则安全（ReDoS 嵌套量词 / 超长 / 语法错误）与文件缺失', () => {
    const dir = path.join(tmp, 'regex');
    const a = write(dir, 'a.txt', 'A');
    expect(() => previewBatchRename({ files: [a], rule: { find: '(a+)+$', useRegex: true } }))
      .toThrow(/嵌套量词|ReDoS/);
    expect(() => previewBatchRename({ files: [a], rule: { find: 'a'.repeat(300), useRegex: true } }))
      .toThrow(/过长/);
    expect(() => previewBatchRename({ files: [a], rule: { find: '[', useRegex: true } }))
      .toThrow(/正则表达式语法错误/);
    expect(() => previewBatchRename({ files: [], rule: {} })).toThrow(/至少选择一个/);
    expect(() => previewBatchRename({ files: [a], rule: { caseMode: 'camel' as never } }))
      .toThrow(/大小写转换仅支持/);

    const missing = previewBatchRename({ files: [path.join(dir, 'missing.txt')], rule: { prefix: 'x-' } });
    expect(missing.items[0].status).toBe('error');
    expect(missing.items[0].error).toMatch(/文件不存在|无法访问/);
    expect(missing.canApply).toBe(false);
  });

  test('executeBatchRename 两阶段临时名中转完成改名，不改动内容且无临时文件残留', () => {
    const dir = path.join(tmp, 'exec');
    const a = write(dir, 'one.txt', 'content-one');
    const b = write(dir, 'two.txt', 'content-two');

    const result = executeBatchRename({ files: [a, b], rule: { prefix: '{index}-', indexStart: 1 } });
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.records).toHaveLength(2);
    expect(result.records[0]).toEqual({ from: a, to: path.join(dir, '1-one.txt') });
    expect(result.records[1]).toEqual({ from: b, to: path.join(dir, '2-two.txt') });

    expect(fs.existsSync(a)).toBe(false);
    expect(fs.existsSync(b)).toBe(false);
    expect(fs.readFileSync(path.join(dir, '1-one.txt'), 'utf-8')).toBe('content-one');
    expect(fs.readFileSync(path.join(dir, '2-two.txt'), 'utf-8')).toBe('content-two');
    expect(fs.readdirSync(dir).some(n => n.startsWith(RENAME_TMP_PREFIX))).toBe(false);
  });

  test('performTwoPhaseRename 两阶段中转支持 A↔B 互换不互相覆盖，阶段二失败时单项回滚', () => {
    const dir = path.join(tmp, 'swap-exec');
    const a = write(dir, 'a.txt', 'content-A');
    const b = write(dir, 'b.txt', 'content-B');

    const swapped = performTwoPhaseRename([{ from: a, to: b }, { from: b, to: a }]);
    expect(swapped.ok).toBe(true);
    expect(swapped.records).toEqual([{ from: a, to: b }, { from: b, to: a }]);
    // 互换后内容不丢失：a.txt 中是原 b.txt 的内容，b.txt 中是原 a.txt 的内容
    expect(fs.readFileSync(a, 'utf-8')).toBe('content-B');
    expect(fs.readFileSync(b, 'utf-8')).toBe('content-A');
    expect(fs.readdirSync(dir).some(n => n.startsWith(RENAME_TMP_PREFIX))).toBe(false);

    // 阶段二失败（目标目录不存在）：临时文件回滚为原名，无临时文件残留
    const c = write(dir, 'c.txt', 'content-C');
    const failed = performTwoPhaseRename([{ from: c, to: path.join(dir, 'missing-dir', 'c-new.txt') }]);
    expect(failed.ok).toBe(false);
    expect(failed.records).toEqual([]);
    expect(failed.failed).toHaveLength(1);
    expect(failed.errors).toHaveLength(1);
    expect(fs.existsSync(c)).toBe(true);
    expect(fs.readFileSync(c, 'utf-8')).toBe('content-C');
    expect(fs.readdirSync(dir).some(n => n.startsWith(RENAME_TMP_PREFIX))).toBe(false);
  });

  test('executeBatchRename 冲突时整体取消且不改动任何文件', () => {
    const dir = path.join(tmp, 'exec2');
    const a = write(dir, 'a.txt', 'A');
    write(dir, 'target.txt', 'T');

    const cancelled = executeBatchRename({ files: [a], rule: { find: 'a', replace: 'target' } });
    expect(cancelled.ok).toBe(false);
    expect(cancelled.records).toEqual([]);
    expect(cancelled.errors.join('')).toMatch(/已取消执行/);
    expect(fs.existsSync(a)).toBe(true);
    expect(fs.readFileSync(a, 'utf-8')).toBe('A');
    expect(fs.readFileSync(path.join(dir, 'target.txt'), 'utf-8')).toBe('T');
  });

  test('undoBatchRename 一键撤销恢复原名，并跳过缺失目标或被占用的原路径', () => {
    const dir = path.join(tmp, 'undo');
    const a = write(dir, 'a.txt', 'A');
    const b = write(dir, 'b.txt', 'B');
    const exec = executeBatchRename({ files: [a, b], rule: { prefix: 'x-' } });
    expect(exec.ok).toBe(true);
    const newA = path.join(dir, 'x-a.txt');
    const newB = path.join(dir, 'x-b.txt');
    expect(fs.existsSync(newA)).toBe(true);

    const undo = undoBatchRename(exec.records);
    expect(undo.ok).toBe(true);
    expect(undo.restored).toHaveLength(2);
    expect(undo.remaining).toEqual([]);
    expect(fs.existsSync(a)).toBe(true);
    expect(fs.existsSync(b)).toBe(true);
    expect(fs.existsSync(newA)).toBe(false);
    expect(fs.existsSync(newB)).toBe(false);
    expect(fs.readFileSync(a, 'utf-8')).toBe('A');

    // 目标文件缺失 → 跳过
    const exec2 = executeBatchRename({ files: [a], rule: { suffix: '-v2' } });
    const renamedA = path.join(dir, 'a-v2.txt');
    expect(exec2.ok).toBe(true);
    fs.rmSync(renamedA);
    const undoMissing = undoBatchRename(exec2.records);
    expect(undoMissing.restored).toEqual([]);
    expect(undoMissing.skipped[0].reason).toMatch(/目标文件不存在/);
    expect(undoMissing.remaining).toHaveLength(1);

    // 原路径被其他文件占用 → 跳过
    const exec3 = executeBatchRename({ files: [b], rule: { suffix: '-v3' } });
    expect(exec3.ok).toBe(true);
    write(dir, 'b.txt', 'occupier');
    const undoOccupied = undoBatchRename(exec3.records);
    expect(undoOccupied.restored).toEqual([]);
    expect(undoOccupied.skipped[0].reason).toMatch(/原文件名已被其他文件占用/);
    expect(fs.readFileSync(path.join(dir, 'b.txt'), 'utf-8')).toBe('occupier');
    expect(fs.existsSync(path.join(dir, 'b-v3.txt'))).toBe(true);

    expect(() => undoBatchRename([])).toThrow(/没有可撤销的重命名记录/);
  });

  test('undoBatchRename 两阶段中转支持 A↔B 互换回滚且不互相覆盖', () => {
    const dir = path.join(tmp, 'swap');
    // 当前磁盘状态为互换后：p 中是原 q 内容，q 中是原 p 内容
    const p = write(dir, 'p.txt', 'Q-original');
    const q = write(dir, 'q.txt', 'P-original');
    const records = [{ from: p, to: q }, { from: q, to: p }];

    const result = undoBatchRename(records);
    expect(result.ok).toBe(true);
    expect(result.restored).toHaveLength(2);
    expect(result.remaining).toEqual([]);
    expect(fs.readFileSync(p, 'utf-8')).toBe('P-original');
    expect(fs.readFileSync(q, 'utf-8')).toBe('Q-original');
    expect(fs.readdirSync(dir).some(n => n.startsWith(RENAME_TMP_PREFIX))).toBe(false);
  });

  test('saveRenameHistory / loadRenameHistory 持久化与容错', () => {
    const store = path.join(tmp, 'store', 'rename-history.json');
    expect(loadRenameHistory(store)).toEqual([]);
    const records = [{ from: path.join(tmp, 'a.txt'), to: path.join(tmp, 'b.txt') }];
    saveRenameHistory(store, records);
    expect(loadRenameHistory(store)).toEqual(records);
    fs.writeFileSync(store, '{broken json', 'utf-8');
    expect(loadRenameHistory(store)).toEqual([]);
    fs.writeFileSync(store, JSON.stringify({ version: 1, records: [{ from: 'x' }, records[0]] }), 'utf-8');
    expect(loadRenameHistory(store)).toEqual(records);
  });

  test('UI / IPC / 命令注册表 / i18n 联动完整且不硬删除', () => {
    const ipc = read('src/main/ipc/convert-ipc.ts');
    for (const channel of [
      'file-dedupe-scan', 'file-dedupe-export', 'file-dedupe-trash',
      'batch-rename-preview', 'batch-rename-execute', 'batch-rename-history', 'batch-rename-undo'
    ]) {
      expect(ipc).toContain(`ipcMain.handle('${channel}'`);
    }
    expect(ipc).toContain('saveRenameHistory');
    expect(ipc).toContain('undoBatchRename');

    const preload = read('src/main/preload.ts');
    for (const api of ['fileDedupeScan', 'fileDedupeExport', 'fileDedupeTrash', 'batchRenamePreview', 'batchRenameExecute', 'batchRenameHistory', 'batchRenameUndo']) {
      expect(preload).toContain(api);
    }
    const dts = read('src/renderer/electron.d.ts');
    for (const api of ['fileDedupeScan', 'fileDedupeExport', 'fileDedupeTrash', 'batchRenamePreview', 'batchRenameExecute', 'batchRenameHistory', 'batchRenameUndo']) {
      expect(dts).toContain(api);
    }

    const view = [
      read('src/renderer/components/FileOrganizeView.tsx'),
      read('src/renderer/components/file-organize/DedupeTab.tsx'),
      read('src/renderer/components/file-organize/BatchRenameTab.tsx'),
      read('src/renderer/components/file-organize/FilenameLintTab.tsx')
    ].join('\n');
    expect(view).toContain('useState<Set<string>>(new Set())');
    expect(view).toContain('organizeTrashConfirm');
    expect(view).toContain('organizeTrashWarning');
    expect(view).toContain('batchRenamePreview');
    expect(view).toContain('fileDedupeTrash');
    expect(view).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    expect(view).not.toMatch(/unlink|rmSync/);

    const docTools = read('src/renderer/components/DocToolsView.tsx');
    expect(docTools).toContain("React.lazy(() => import('./FileOrganizeView'))");
    expect(docTools).toContain("'organize'");
    expect(docTools).toContain('docToolsTabOrganize');

    const palette = read('src/renderer/components/command-registry.ts');
    expect(palette).toContain("tab: 'organize'");
    expect(palette).toContain("'organize'");

    // 主侧边栏不新增顶级导航
    const sidebar = read('src/renderer/components/Sidebar.tsx');
    expect(sidebar).not.toContain('organize');

    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const) {
      for (const key of ['docToolsTabOrganize', 'organizeModeDedupe', 'organizeModeRename', 'organizeSummary', 'organizeTrashConfirm', 'organizeRenamePreview'] as const) {
        expect(translate(locale, key).trim().length).toBeGreaterThan(0);
      }
      expect(translate(locale, 'organizeRenameApply', { count: 3 })).toContain('3');
    }
  });
});
