import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildBatchOutputPath, runPdfBatch, stripPdfMetadata } from '../src/converter/pdf-tools';
import {
  deletePdfRecipe, getPdfRecipesPath, loadPdfRecipes, normalizePdfPipelineRecipe,
  runPdfRecipe, serializePdfPipelineRecipe, upsertPdfRecipe
} from '../src/main/pdf-pipeline';
import { exportBackup, importBackup } from '../src/main/backup-service';

let tmp: string;
let userData: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v34p2-'));
  userData = path.join(tmp, 'userData');
  fs.mkdirSync(userData, { recursive: true });
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function makePdf(filePath: string, pages: string[] = ['Hello']): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PDFDocument, StandardFonts } = require('pdf-lib') as typeof import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([300, 200]);
    page.drawText(text, { x: 20, y: 160, size: 14, font });
  }
  fs.writeFileSync(filePath, await doc.save());
}

describe('v3.4 阶段 2：PDF 批量模式', () => {
  test('命名模板与碰撞递增', () => {
    const out = path.join(tmp, 'out');
    fs.mkdirSync(out, { recursive: true });
    const input = path.join(tmp, 'report.pdf');
    expect(buildBatchOutputPath(input, out, '-watermarked')).toBe(path.join(out, 'report-watermarked.pdf'));
    fs.writeFileSync(path.join(out, 'report-watermarked.pdf'), 'x');
    expect(buildBatchOutputPath(input, out, '-watermarked')).toBe(path.join(out, 'report-watermarked-2.pdf'));
    fs.writeFileSync(path.join(out, 'report-watermarked-2.pdf'), 'x');
    expect(buildBatchOutputPath(input, out, '-watermarked')).toBe(path.join(out, 'report-watermarked-3.pdf'));
  });

  test('批量执行单个失败不阻断整批并返回结构化结果', async () => {
    const out = path.join(tmp, 'out');
    const good1 = path.join(tmp, 'good1.pdf');
    const good2 = path.join(tmp, 'good2.pdf');
    const bad = path.join(tmp, 'bad.pdf');
    await makePdf(good1);
    await makePdf(good2);
    fs.writeFileSync(bad, '%PDF-1.4 broken');

    const result = await runPdfBatch([good1, bad, good2], out, '-clean',
      async (inputPath, outputPath) => stripPdfMetadata(inputPath, outputPath));
    expect(result.succeeded.map(p => path.basename(p))).toEqual(['good1-clean.pdf', 'good2-clean.pdf']);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].inputPath).toBe(bad);
    expect(result.failed[0].error).toBeTruthy();
    expect(fs.existsSync(path.join(out, 'good1-clean.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(out, 'good2-clean.pdf'))).toBe(true);
  });
});

describe('v3.4 阶段 2：可编排 PDF Recipe 与持久化', () => {
  test('Recipe 持久化强制剥离任何密码字段', () => {
    const saved = upsertPdfRecipe(userData, {
      id: 'r1', name: '归档流水线',
      steps: [
        { type: 'merge', enabled: true },
        { type: 'encrypt', enabled: true, params: { userPassword: 'secret-1', password: 'secret-2', ownerPassword: 'secret-3' } },
        { type: 'unknown-step', enabled: true }
      ]
    });
    expect(saved).toHaveLength(1);
    expect(saved[0].steps.map(s => s.type)).toEqual(['merge', 'encrypt']);
    const raw = fs.readFileSync(getPdfRecipesPath(userData), 'utf-8');
    expect(raw).not.toContain('secret-1');
    expect(raw).not.toContain('secret-2');
    expect(raw).not.toContain('secret-3');
    expect(raw).not.toMatch(/password/i);

    expect(serializePdfPipelineRecipe(saved[0]).steps[1].params).toBeUndefined();
    expect(loadPdfRecipes(userData)[0].name).toBe('归档流水线');
    expect(deletePdfRecipe(userData, 'r1')).toHaveLength(0);
  });

  test('按勾选顺序执行 Recipe：merge → strip-metadata → page-numbers', async () => {
    const a = path.join(tmp, 'a.pdf');
    const b = path.join(tmp, 'b.pdf');
    await makePdf(a, ['Page A']);
    await makePdf(b, ['Page B']);
    const recipe = normalizePdfPipelineRecipe({
      id: 'r2', name: '合并清理加页码',
      steps: [
        { type: 'merge', enabled: true },
        { type: 'compress', enabled: false },
        { type: 'strip-metadata', enabled: true },
        { type: 'page-numbers', enabled: true, params: { format: '1' } }
      ]
    })!;
    const outputPath = path.join(tmp, 'final.pdf');
    const res = await runPdfRecipe({ inputPaths: [a, b], outputPath, recipe });
    expect(res.steps).toEqual(['merge', 'strip-metadata', 'page-numbers']);
    expect(fs.existsSync(outputPath)).toBe(true);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PDFDocument } = require('pdf-lib') as typeof import('pdf-lib');
    expect((await PDFDocument.load(fs.readFileSync(outputPath))).getPageCount()).toBe(2);
  });

  test('含 encrypt 步骤时密码仅运行时提供，缺失即拒绝执行', async () => {
    const a = path.join(tmp, 'a.pdf');
    const b = path.join(tmp, 'b.pdf');
    await makePdf(a);
    await makePdf(b);
    const recipe = normalizePdfPipelineRecipe({
      id: 'r3', name: '加密归档',
      steps: [{ type: 'merge', enabled: true }, { type: 'encrypt', enabled: true }]
    })!;
    const outputPath = path.join(tmp, 'encrypted.pdf');
    await expect(runPdfRecipe({ inputPaths: [a, b], outputPath, recipe }))
      .rejects.toThrow('打开密码');
    expect(fs.existsSync(outputPath)).toBe(false);

    const ok = await runPdfRecipe({ inputPaths: [a, b], outputPath, recipe, password: 'run-only-pass' });
    expect(ok.steps).toEqual(['merge', 'encrypt']);
    expect(fs.existsSync(outputPath)).toBe(true);
    // 密码不应因执行而出现在持久化 Recipe 中
    upsertPdfRecipe(userData, recipe);
    expect(fs.readFileSync(getPdfRecipesPath(userData), 'utf-8')).not.toContain('run-only-pass');
  });

  test('空步骤 / 未勾选步骤拒绝执行', async () => {
    const a = path.join(tmp, 'a.pdf');
    await makePdf(a);
    const recipe = normalizePdfPipelineRecipe({
      id: 'r4', name: '全未勾选',
      steps: [{ type: 'merge', enabled: false }, { type: 'compress', enabled: false }]
    })!;
    await expect(runPdfRecipe({ inputPaths: [a], outputPath: path.join(tmp, 'o.pdf'), recipe }))
      .rejects.toThrow('至少勾选一个步骤');
  });

  test('PDF Recipe 纳入配置备份与恢复，且备份内不含密码', async () => {
    upsertPdfRecipe(userData, {
      id: 'r5', name: '备份验证',
      steps: [{ type: 'strip-metadata', enabled: true, params: { password: 'backup-leak' } }]
    });
    fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ schemaVersion: 1, apiKeyEncrypted: 'x' }), 'utf-8');
    const zipPath = path.join(tmp, 'backup.zip');
    await exportBackup(userData, zipPath);
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    expect(zip.file('pdf-recipes.json')).not.toBeNull();
    const content = await zip.file('pdf-recipes.json')!.async('string');
    expect(content).toContain('备份验证');
    expect(content).not.toContain('backup-leak');

    const targetUserData = path.join(tmp, 'restored');
    fs.mkdirSync(targetUserData, { recursive: true });
    const res = await importBackup(targetUserData, fs.readFileSync(zipPath));
    expect(res.ok).toBe(true);
    expect(loadPdfRecipes(targetUserData)[0].name).toBe('备份验证');
  });
});
