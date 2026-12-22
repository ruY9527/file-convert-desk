import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { OverwriteConfirmError, getOutputPath } from '../src/converter';
import { buildPdfHtml } from '../src/converter/pdf-styles';
import { loadSettings, normalizeSettings, saveSettings } from '../src/main/settings-store';
import { DEFAULT_SETTINGS } from '../src/types';
import { RECOMMENDED_FORMAT, availableTargets, defaultTargetFormat } from '../src/renderer/utils/file';

describe('文件名冲突策略', () => {
  const source = path.join(os.tmpdir(), 'reports', 'report.md');
  const exists = (target: string) => path.basename(target) === 'report.pdf';

  test('自动追加序号：同名文件存在时生成 report (1).pdf', () => {
    const output = getOutputPath(source, { targetFormat: 'pdf', conflictStrategy: 'auto-number' }, exists);
    expect(output).toBe(path.join(os.tmpdir(), 'reports', 'report (1).pdf'));
  });

  test('_converted 后缀策略：同名文件存在时生成 report_converted.pdf', () => {
    const output = getOutputPath(source, { targetFormat: 'pdf', conflictStrategy: 'suffix-converted' }, exists);
    expect(output).toBe(path.join(os.tmpdir(), 'reports', 'report_converted.pdf'));
  });

  test('覆盖确认策略：未确认时抛出结构化错误', () => {
    expect(() => getOutputPath(
      source,
      { targetFormat: 'pdf', conflictStrategy: 'overwrite-confirm' },
      exists
    )).toThrow(OverwriteConfirmError);

    try {
      getOutputPath(source, { targetFormat: 'pdf', conflictStrategy: 'overwrite-confirm' }, exists);
    } catch (error) {
      expect((error as OverwriteConfirmError).code).toBe('OVERWRITE_CONFIRM_REQUIRED');
      expect((error as OverwriteConfirmError).candidatePath).toBe(
        path.join(os.tmpdir(), 'reports', 'report.pdf')
      );
    }
  });

  test('覆盖确认策略：用户确认后返回原目标路径', () => {
    const output = getOutputPath(source, {
      targetFormat: 'pdf',
      conflictStrategy: 'overwrite-confirm',
      allowOverwrite: true
    }, exists);
    expect(output).toBe(path.join(os.tmpdir(), 'reports', 'report.pdf'));
  });

  test('源文件永不被覆盖：所有策略都改用 _converted 名称', () => {
    const txtSource = path.join(os.tmpdir(), 'reports', 'notes.txt');
    const noFilesExist = () => false;
    for (const strategy of ['auto-number', 'suffix-converted', 'overwrite-confirm'] as const) {
      expect(getOutputPath(txtSource, { targetFormat: 'txt', conflictStrategy: strategy }, noFilesExist))
        .toBe(path.join(os.tmpdir(), 'reports', 'notes_converted.txt'));
    }
  });

  test('目标文件不冲突时按原名输出', () => {
    const output = getOutputPath(source, { targetFormat: 'pdf' }, () => false);
    expect(output).toBe(path.join(os.tmpdir(), 'reports', 'report.pdf'));
  });
});

describe('PDF 内置排版主题', () => {
  test('三种主题生成不同的 CSS，且都包含 @page 规则', () => {
    const clean = buildPdfHtml('<p>正文</p>', { targetFormat: 'pdf', pdfTheme: 'clean' });
    const academic = buildPdfHtml('<p>正文</p>', { targetFormat: 'pdf', pdfTheme: 'academic' });
    const dark = buildPdfHtml('<p>正文</p>', { targetFormat: 'pdf', pdfTheme: 'dark-code' });

    expect(clean).toContain('@page');
    expect(academic).toContain('Georgia');
    expect(dark).toContain('#1e1e1e');
    expect(new Set([clean, academic, dark]).size).toBe(3);
  });

  test('页面大小与页边距真实写入 @page', () => {
    const html = buildPdfHtml('<p>正文</p>', {
      targetFormat: 'pdf',
      pageSize: 'Letter',
      margins: 'wide'
    });
    expect(html).toContain('@page { size: Letter; margin: 1.5in; }');
  });

  test('打印模板清洗危险内容', () => {
    const html = buildPdfHtml('<p>正文</p><script>alert(1)</script>', { targetFormat: 'pdf' });
    expect(html).toContain('正文');
    expect(html).not.toContain('<script');
  });
});

describe('偏好设置持久化', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-settings-'));

  afterAll(() => {
    fs.readdirSync(tempDir).forEach(name => fs.unlinkSync(path.join(tempDir, name)));
    fs.rmdirSync(tempDir);
  });

  test('首次读取返回默认值', () => {
    expect(loadSettings(tempDir)).toEqual(DEFAULT_SETTINGS);
  });

  test('保存后重新读取保留偏好与窗口状态', () => {
    saveSettings(tempDir, { conflictStrategy: 'suffix-converted', pdfTheme: 'dark-code' });
    saveSettings(tempDir, { windowBounds: { x: 10, y: 20, width: 1024, height: 768 } });

    const loaded = loadSettings(tempDir);
    expect(loaded.conflictStrategy).toBe('suffix-converted');
    expect(loaded.pdfTheme).toBe('dark-code');
    expect(loaded.windowBounds).toEqual({ x: 10, y: 20, width: 1024, height: 768 });
  });

  test('损坏的字段回退默认值而不是让应用崩溃', () => {
    const normalized = normalizeSettings({ outputMode: 'unknown', pdfTheme: 123, pageSize: 'A3' });
    expect(normalized.outputMode).toBe(DEFAULT_SETTINGS.outputMode);
    expect(normalized.pdfTheme).toBe(DEFAULT_SETTINGS.pdfTheme);
    expect(normalized.pageSize).toBe(DEFAULT_SETTINGS.pageSize);
  });

  test('损坏的 JSON 文件回退默认值', () => {
    fs.writeFileSync(path.join(tempDir, 'settings.json'), '{ not valid json');
    expect(loadSettings(tempDir)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('智能格式推荐', () => {
  test('每种源格式都给出推荐目标格式', () => {
    expect(RECOMMENDED_FORMAT.pdf).toBe('docx');
    expect(RECOMMENDED_FORMAT.docx).toBe('pdf');
    expect(RECOMMENDED_FORMAT.md).toBe('pdf');
    expect(RECOMMENDED_FORMAT.html).toBe('md');
    expect(RECOMMENDED_FORMAT.txt).toBe('docx');
    Object.entries(RECOMMENDED_FORMAT).forEach(([source, target]) => {
      expect(target).not.toBe(source);
    });
  });

  test('可选格式过滤源格式自身', () => {
    expect(availableTargets('pdf')).not.toContain('pdf');
    expect(availableTargets('md')).toEqual(['pdf', 'docx', 'html', 'txt']);
  });

  test('与源格式冲突时自动切换到推荐格式', () => {
    expect(defaultTargetFormat('html', 'html')).toBe('md');
    expect(defaultTargetFormat('pdf', 'docx')).toBe('docx');
  });
});
