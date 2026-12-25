import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import { buildStaticSiteZip } from '../src/converter/static-site-builder';
import { formatDirTreeMarkdown, generateDirTreeReport } from '../src/converter/dir-tree-report';

describe('v4.9 Phase 3: Static Site Builder & Dir Tree Report', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v49-p3-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('buildStaticSiteZip 打包可离线打开的静态知识库并清洗危险脚本', async () => {
    const md = path.join(tmpDir, 'guide.md');
    const html = path.join(tmpDir, 'raw.html');
    fs.writeFileSync(md, '# Hello Guide\n\nOffline docs content.\n', 'utf-8');
    fs.writeFileSync(html, '<h2>Safe</h2><script>alert(1)</script>', 'utf-8');

    const outZip = path.join(tmpDir, 'kb.zip');
    const res = await buildStaticSiteZip({ inputPaths: [md, html], outputZipPath: outZip, siteTitle: 'MyKB' });
    expect(res.pageCount).toBe(2);

    const zip = await JSZip.loadAsync(fs.readFileSync(outZip));
    expect(zip.file('index.html')).toBeTruthy();
    expect(zip.file('assets/style.css')).toBeTruthy();
    expect(zip.file('assets/search.js')).toBeTruthy();
    const rawPage = await zip.file(res.pages[1].slug + '.html')?.async('string');
    expect(rawPage).not.toContain('<script>alert(1)</script>');
  });

  test('generateDirTreeReport 生成 ASCII 目录树与扩展名分布', () => {
    const sub = path.join(tmpDir, 'docs');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'a.txt'), '12345', 'utf-8');
    fs.writeFileSync(path.join(sub, 'b.md'), '# hi', 'utf-8');

    const report = generateDirTreeReport(tmpDir);
    expect(report.totalFiles).toBe(2);
    expect(report.totalDirs).toBe(1);
    expect(report.asciiTree).toContain('a.txt');
    expect(report.byExtension.some(e => e.ext === '.txt')).toBe(true);
    expect(formatDirTreeMarkdown(report)).toContain('目录档案盘点报告');
  });
});
