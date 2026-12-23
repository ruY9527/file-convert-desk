import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileConverter, getOutputPath } from '../src/converter';
import { JobQueue } from '../src/main/job-queue';
import { getMissingKeys } from '../src/i18n';
import { LOCALES } from '../src/i18n';

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v24p2-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('v2.4 阶段 2：边界场景与跨平台健壮性', () => {
  const converter = new FileConverter(async () => Buffer.from('%PDF-1.4\n%%EOF'));

  test('含中文、空格、特殊符号的路径读写正常', async () => {
    const name = '报告 2026 (终版) #1 & 测试';
    const input = path.join(tmp, `${name}.md`);
    const outDir = path.join(tmp, '输出 目录');
    fs.writeFileSync(input, '# 标题\n\n正文内容');
    const res = await converter.convert(input, { targetFormat: 'html', outputDir: outDir });
    expect(res.success).toBe(true);
    expect(res.outputPath).toBe(path.join(outDir, `${name}.html`));
    expect(fs.readFileSync(res.outputPath!, 'utf-8')).toContain('正文内容');
  });

  test('0 字节空文件不崩溃', async () => {
    const input = path.join(tmp, 'empty.md');
    fs.writeFileSync(input, '');
    const res = await converter.convert(input, { targetFormat: 'html', outputDir: tmp });
    expect(res.success).toBe(true);
    expect(fs.existsSync(res.outputPath!)).toBe(true);
  });

  test('损坏的 PDF/DOCX/XLSX/EPUB/PPTX 返回友好错误且无堆栈', async () => {
    const cases: [string, any][] = [
      ['bad.pdf', 'docx'], ['bad.docx', 'md'], ['bad.xlsx', 'csv'],
      ['bad.epub', 'html'], ['bad.pptx', 'md']
    ];
    for (const [name, target] of cases) {
      const input = path.join(tmp, name);
      fs.writeFileSync(input, name.endsWith('.pdf') ? '%PDF-1.4\ngarbage' : 'PK\x03\x04corrupt');
      const res = await converter.convert(input, { targetFormat: target, outputDir: tmp });
      expect(res.success).toBe(false);
      expect(res.error).toBeTruthy();
      expect(res.error).not.toContain('at ');
      expect(res.error).not.toMatch(/Error:/);
      expect(res.error).not.toContain(tmp);
    }
  });

  test('错误映射覆盖权限/空间/路径过长/损坏，且不泄漏堆栈', () => {
    expect(converter.getUserFriendlyError('EACCES: permission denied')).toContain('权限');
    expect(converter.getUserFriendlyError('ENOSPC: no space left')).toContain('磁盘空间');
    expect(converter.getUserFriendlyError('ENAMETOOLONG')).toContain('太长');
    expect(converter.getUserFriendlyError('Corrupted zip')).toContain('损坏');
    expect(converter.getUserFriendlyError('InvalidPDFException')).toContain('损坏');
    const friendly = converter.getUserFriendlyError('TypeError: at /long/stack/trace');
    expect(friendly).not.toContain('at ');
    expect(friendly).not.toContain('/long/stack');
  });

  test('长中文文件名在合法范围内生成输出路径', () => {
    const input = path.join(tmp, 'a'.repeat(80) + '.md');
    const out = getOutputPath(input, { targetFormat: 'txt' });
    expect(out.endsWith('a'.repeat(80) + '.txt')).toBe(true);
  });

  test('快速连续取消任务不会叠加定时器或抛错', async () => {
    let cancelCount = 0;
    let terminated = false;
    const queue = new JobQueue(() => ({
      postMessage: (msg: any) => { if (msg.type === 'cancel') cancelCount++; },
      onMessage: () => {},
      onExit: () => {},
      terminate: () => { terminated = true; }
    }), async () => Buffer.alloc(0), { defaultTimeoutMs: 60000 });
    queue.submit({ source: 'manual', inputPath: 'x.md', options: { targetFormat: 'html' } });
    // 等待任务进入 running
    await new Promise(r => setTimeout(r, 20));
    const job = queue.listJobs()[0];
    expect(queue.cancelJob(job.id)).toBe(true);
    expect(queue.cancelJob(job.id)).toBe(true);
    expect(queue.cancelJob(job.id)).toBe(true);
    expect(cancelCount).toBe(1);
    queue.shutdown();
    expect(terminated).toBe(true);
  });

  test('shutdown 结算所有未完成任务，避免悬挂 Promise', async () => {
    const queue = new JobQueue(() => ({
      postMessage: () => {},
      onMessage: () => {},
      onExit: () => {},
      terminate: () => {}
    }), async () => Buffer.alloc(0), { maxConcurrency: 1, defaultTimeoutMs: 60000 });
    const a = queue.submit({ source: 'manual', inputPath: 'a.md', options: { targetFormat: 'html' } });
    const b = queue.submit({ source: 'manual', inputPath: 'b.md', options: { targetFormat: 'html' } });
    queue.shutdown();
    const [ra, rb] = await Promise.all([a.done, b.done]);
    expect(ra.success).toBe(false);
    expect(rb.success).toBe(false);
  });

  test('错误提示全部接入 i18n，四语言包无缺失 key', () => {
    for (const locale of LOCALES.map(l => l.value)) {
      expect(getMissingKeys(locale)).toEqual([]);
    }
  });
});
