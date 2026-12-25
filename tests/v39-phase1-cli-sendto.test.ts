import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import { runCli } from '../src/cli';
import { savePreset } from '../src/main/preset-store';
import { upsertWorkflow } from '../src/main/workflow-store';
import { getSendToActions } from '../src/renderer/utils/send-to';

async function makePdf(filePath: string, pages = 2): Promise<void> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([200, 200]);
  fs.writeFileSync(filePath, await doc.save());
}

describe('v3.9 Phase 1: CLI Alignment for v3.8 & SendTo Relay', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v39-p1-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('CLI 支持 fcd book、pdf annotations、pdf bates 与 workflow list|run', async () => {
    const ch1 = path.join(tmpDir, '1.md');
    const ch2 = path.join(tmpDir, '2.md');
    fs.writeFileSync(ch1, '# 第一章\n你好', 'utf-8');
    fs.writeFileSync(ch2, '# 第二章\n世界', 'utf-8');

    const epubOut = path.join(tmpDir, 'book.epub');
    const bookRes = await runCli(['book', ch1, ch2, '-o', epubOut, '--title', '测试书', '--author', 'Tester', '--json'], { userDataDir: tmpDir });
    expect(bookRes.exitCode).toBe(0);
    expect(JSON.parse(bookRes.stdout).chapterCount).toBe(2);
    expect(fs.existsSync(epubOut)).toBe(true);

    const pdf = path.join(tmpDir, 'doc.pdf');
    await makePdf(pdf, 2);
    const annRes = await runCli(['pdf', 'annotations', pdf, '--json'], { userDataDir: tmpDir });
    expect(annRes.exitCode).toBe(0);
    expect(JSON.parse(annRes.stdout).totalPages).toBe(2);

    const batesDir = path.join(tmpDir, 'bates');
    const batesRes = await runCli(['pdf', 'bates', pdf, '-o', batesDir, '--prefix', 'T-', '--digits', '4', '--json'], { userDataDir: tmpDir });
    expect(batesRes.exitCode).toBe(0);
    expect(JSON.parse(batesRes.stdout).files[0].firstBates).toBe('T-0001');

    savePreset(tmpDir, { id: 'p-txt', name: 'TXT', targetFormat: 'txt', options: {} });
    upsertWorkflow(tmpDir, { id: 'wf-cli', name: 'CLI 工作流', presetId: 'p-txt', generateSha256: true });

    const listRes = await runCli(['workflow', 'list', '--json'], { userDataDir: tmpDir });
    expect(listRes.exitCode).toBe(0);
    expect(JSON.parse(listRes.stdout).length).toBe(1);

    const wfOut = path.join(tmpDir, 'wf-out');
    const runRes = await runCli(['workflow', 'run', 'wf-cli', ch1, '-o', wfOut, '--json'], { userDataDir: tmpDir });
    expect(runRes.exitCode).toBe(0);
    expect(JSON.parse(runRes.stdout).checksumFiles.length).toBe(1);
  });

  test('getSendToActions 包含 v3.8 批注提取、贝茨编号与电子书生成器接力项', () => {
    const pdfIds = getSendToActions('a.pdf').map(a => a.id);
    expect(pdfIds).toContain('pdf.annotations');
    expect(pdfIds).toContain('pdf.bates');

    const mdIds = getSendToActions('note.md').map(a => a.id);
    expect(mdIds).toContain('docs.bookbuilder');
  });
});
