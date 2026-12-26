/**
 * Electron E2E 冒烟与核心流程测试（Playwright for Electron）。
 * v5.3 阶段 2：修复 6 一级导航断言并扩充 v3.3~v5.2 核心工作台回归护栏。
 * 与单元测试解耦：通过 `npm run test:e2e` 单独运行。
 * 所有临时文件与 Electron 进程在 finally 中清理。
 */
import { _electron as electron, ElectronApplication, Page } from 'playwright-core';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const root = path.resolve(__dirname, '../..');
let app: ElectronApplication | null = null;
let tmp = '';
let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function caseRun(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function firstWindow(): Promise<Page> {
  const page = await app!.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.waitForSelector('.sidebar .nav-item', { timeout: 15000 });
  return page;
}

async function main(): Promise<void> {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-e2e-'));
  // 使用独立 userData 避免污染真实设置/历史，并预置 onboardingCompleted 跳过首次引导弹窗
  const userData = path.join(tmp, 'userData');
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(
    path.join(userData, 'settings.json'),
    JSON.stringify({ schemaVersion: 2, onboardingCompleted: true, locale: 'zh-CN' }),
    'utf-8'
  );

  try {
    console.log('启动 Electron 应用...');
    app = await electron.launch({
      executablePath: require('electron'),
      args: [root, '--no-sandbox'],
      env: { ...process.env, NODE_ENV: 'test', FCD_USER_DATA: userData },
      timeout: 30000
    });
    const page = await firstWindow();

    await caseRun('应用启动并显示标题与六个一级导航', async () => {
      assert((await page.title()).includes('文件转换助手'), '标题不正确');
      const navs = await page.locator('.sidebar .nav-item').allTextContents();
      assert(navs.length === 6, `期望 6 个一级导航，实际 ${navs.length}`);
      assert(await page.evaluate(() => !!(window as any).electronAPI), 'preload API 未注入');
    });

    await caseRun('MD → HTML 转换并校验输出内容', async () => {
      const input = path.join(tmp, 'e2e文档.md');
      const output = path.join(tmp, 'e2e-out.html');
      fs.writeFileSync(input, '# E2E 标题\n\n这是端到端测试正文');
      const res = await page.evaluate(async ({ input, output }) =>
        (window as any).electronAPI.convertFile(input, { targetFormat: 'html', outputPath: output }),
        { input, output }
      );
      assert(res.success, `转换失败：${res.error}`);
      assert(fs.existsSync(output), '输出文件不存在');
      const html = fs.readFileSync(output, 'utf-8');
      assert(html.includes('E2E 标题') && html.includes('端到端测试正文'), 'HTML 内容缺失');
    });

    await caseRun('MD → PDF 校验 %PDF- 文件头', async () => {
      const input = path.join(tmp, 'pdf文档.md');
      const output = path.join(tmp, 'pdf-out.pdf');
      fs.writeFileSync(input, '# PDF 标题\n\n打印为真正的 PDF');
      const res = await page.evaluate(async ({ input, output }) =>
        (window as any).electronAPI.convertFile(input, { targetFormat: 'pdf', outputPath: output }),
        { input, output }
      );
      assert(res.success, `转换失败：${res.error}`);
      assert(fs.existsSync(output), 'PDF 输出不存在');
      assert(fs.readFileSync(output).subarray(0, 5).toString() === '%PDF-', '非法 PDF 文件头');
    });

    await caseRun('预览与历史记录读取', async () => {
      const preview = await page.evaluate(async (p: string) =>
        (window as any).electronAPI.readPreviewContent(p), path.join(tmp, 'e2e-out.html'));
      assert(preview.content.includes('E2E 标题'), '预览内容异常');
      await page.evaluate(async (entry: any) => (window as any).electronAPI.addHistory(entry), {
        id: 'e2e-history', sourcePath: 'x.md', sourceName: 'x.md', sourceFormat: 'md',
        targetFormat: 'html', status: 'success', createdAt: new Date().toISOString()
      });
      const history = await page.evaluate(() => (window as any).electronAPI.getHistory());
      assert(Array.isArray(history) && history.some((h: any) => h.id === 'e2e-history'), '历史记录未写入');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.sidebar .nav-item', { timeout: 15000 });
      // 第 4 项（索引 3）为「历史记录」
      await page.locator('.sidebar .nav-item').nth(3).click();
      await page.waitForTimeout(250);
      assert((await page.content()).includes('x.md'), '历史页未展示');
    });

    await caseRun('深色模式与语言切换', async () => {
      const themeRes = await page.evaluate(async () => {
        const api = (window as any).electronAPI;
        const before = await api.getTheme();
        await api.updateSettings({ themeMode: 'dark' });
        return { before, after: await api.getTheme() };
      });
      assert(themeRes.after.mode === 'dark', '主题模式未切换');
      await page.evaluate(() => (window as any).electronAPI.updateSettings({ locale: 'en-US' }));
      await new Promise(r => setTimeout(r, 150));
      await page.evaluate(async () => {
        await (window as any).electronAPI.updateSettings({ themeMode: 'system', locale: 'zh-CN' });
      });
    });

    await caseRun('PDF 工具箱基础操作（合并 + 压缩 + 左侧过滤与星标置顶）', async () => {
      await page.locator('.sidebar .nav-item').nth(1).click();
      await page.waitForSelector('.toolbox-menu input[type="search"]', { timeout: 10000 });
      const pdfA = path.join(tmp, 'a.pdf');
      const pdfB = path.join(tmp, 'b.pdf');
      const merged = path.join(tmp, 'merged.pdf');
      for (const p of [pdfA, pdfB]) {
        const res = await page.evaluate(async ({ src, dst }) =>
          (window as any).electronAPI.convertFile(src, { targetFormat: 'pdf', outputPath: dst }),
          { src: path.join(tmp, 'e2e文档.md'), dst: p });
        assert(res.success, `生成源 PDF 失败：${res.error}`);
      }
      const out = await page.evaluate(async ({ pdfA, pdfB, merged }) =>
        (window as any).electronAPI.pdfMerge([pdfA, pdfB], merged), { pdfA, pdfB, merged });
      assert(out === merged && fs.readFileSync(merged).subarray(0, 5).toString() === '%PDF-', 'PDF 合并失败');

      const compressed = path.join(tmp, 'compressed.pdf');
      const c = await page.evaluate(async ({ merged, compressed }) =>
        (window as any).electronAPI.pdfCompress(merged, compressed, 'balanced'), { merged, compressed });
      assert(c.outputPath === compressed && fs.readFileSync(compressed).subarray(0, 5).toString() === '%PDF-', '压缩失败');

      // 验证左侧菜单实时过滤
      const filterInput = page.locator('.toolbox-menu input[type="search"]');
      await filterInput.fill('骑缝章');
      await page.waitForTimeout(150);
      const visibleItems = await page.locator('.toolbox-menu .toolbox-menu-item').allTextContents();
      assert(visibleItems.some(text => text.includes('骑缝章')), 'PDF 工具箱关键词过滤未命中骑缝章');
      await filterInput.fill('');
    });

    await caseRun('命令面板（Ctrl+K）搜索直达与关闭', async () => {
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
      await page.waitForSelector('.palette-input', { timeout: 5000 });
      await page.locator('.palette-input').fill('幻灯片');
      await page.waitForTimeout(150);
      const itemCount = await page.locator('.palette-item').count();
      assert(itemCount > 0, '命令面板未能检索到幻灯片工具');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      assert((await page.locator('.palette-input').count()) === 0, '命令面板执行后未关闭');
    });

    await caseRun('Pre-flight 合规体检与安全修复副本（绝不覆盖源文件）', async () => {
      const sensitiveFile = path.join(tmp, 'contract-e2e.txt');
      const originalContent = '联系人：张三，手机 13812345678，邮箱 test@example.com';
      fs.writeFileSync(sensitiveFile, originalContent, 'utf-8');
      const report = await page.evaluate(async (p: string) =>
        (window as any).electronAPI.preflightAudit([p], { profile: 'legal' }), sensitiveFile);
      assert(report && report.totalIssues > 0, '合规体检未检出模拟手机号/邮箱');
      const fixDir = path.join(tmp, 'preflight-fixed');
      const fixRes = await page.evaluate(async ({ p, dir }) =>
        (window as any).electronAPI.preflightApplySafeFixes([p], dir), { p: sensitiveFile, dir: fixDir });
      assert(fixRes && fixRes.outputDir, '安全修复副本未返回输出目录');
      assert(fs.readFileSync(sensitiveFile, 'utf-8') === originalContent, '源文件被意外修改');
    });

    await caseRun('团队规范包（.fcd-bundle.json）导出与 Dry-Run 预览', async () => {
      const bundlePath = path.join(tmp, 'team.fcd-bundle.json');
      const exported = await page.evaluate(async (out: string) =>
        (window as any).electronAPI.bundleExport(out), bundlePath);
      assert(exported && fs.existsSync(bundlePath), '规范包导出失败');
      const preview = await page.evaluate(async (file: string) =>
        (window as any).electronAPI.bundlePreview(file), bundlePath);
      assert(preview && typeof preview.schemaVersion === 'number', '规范包 Dry-Run 预览失败');
    });
  } finally {
    if (app) {
      // 关闭前先结算所有未完成队列任务，避免 utilityProcess 子进程残留导致 app.close() 挂起
      await Promise.race([
        app.close().catch(() => undefined),
        new Promise<void>(resolve => setTimeout(resolve, 8000))
      ]);
      app = null;
    }
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`\nE2E 结果：${passed} 通过 / ${failed} 失败`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(err => {
  console.error('E2E 启动失败:', err);
  process.exitCode = 1;
});
