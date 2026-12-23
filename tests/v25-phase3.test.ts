import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { groupAnnotations, PdfAnnotation, toCanvasRect, toPdfRect, annotatePdf } from '../src/converter/pdf-annotate';
import { loadPdfJs } from '../src/converter/dynamic-import';
import { deleteSignature, importSignature, listSignatures, renameSignature, saveSignature } from '../src/main/signature-store';

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('v2.5 阶段 3：PDF 坐标换算与分组', () => {
  test('toPdfRect 显式执行 Y 轴翻转：pdfY = pageHeight - (y + height) * pageHeight', () => {
    const rect = toPdfRect({ pageIndex: 0, x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 595, 842);
    expect(rect.x).toBeCloseTo(59.5, 5);
    expect(rect.width).toBeCloseTo(178.5, 5);
    expect(rect.height).toBeCloseTo(84.2, 5);
    expect(rect.y).toBeCloseTo(842 - (0.2 + 0.1) * 842, 5);
    expect(rect.y).toBeCloseTo(589.4, 5);
  });

  test('toCanvasRect 保持左上原点，不做 Y 轴翻转', () => {
    const rect = toCanvasRect({ pageIndex: 0, x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 1190, 1684);
    expect(rect.x).toBeCloseTo(119, 5);
    expect(rect.y).toBeCloseTo(336.8, 5);
    expect(rect.width).toBeCloseTo(357, 5);
    expect(rect.height).toBeCloseTo(168.4, 5);
  });

  test('groupAnnotations 过滤越界页码', () => {
    const list: PdfAnnotation[] = [
      { type: 'redact', pageIndex: 0, x: 0, y: 0, width: 0.2, height: 0.2, color: '#000000' },
      { type: 'redact', pageIndex: 5, x: 0, y: 0, width: 0.2, height: 0.2, color: '#000000' },
      { type: 'redact', pageIndex: -1, x: 0, y: 0, width: 0.2, height: 0.2, color: '#000000' }
    ];
    const grouped = groupAnnotations(list, 2);
    expect(grouped.size).toBe(1);
    expect(grouped.get(0)).toHaveLength(1);
  });
});

describe('v2.5 阶段 3：真实打码不可提取与未打码页矢量保留', () => {
  test('打码页底层文字无法被 pdfjs-dist 再次提取，未打码页仍保留可选中文字', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-annotate-'));
    const source = path.join(dir, 'source.pdf');
    const output = path.join(dir, 'annotated.pdf');
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([595, 842]);
    p1.drawText('SECRET_TOKEN_ALPHA', { x: 70, y: 700, size: 14, font });
    const p2 = doc.addPage([595, 842]);
    p2.drawText('PUBLIC_TEXT_BETA', { x: 70, y: 700, size: 14, font });
    fs.writeFileSync(source, await doc.save());

    const annotations: PdfAnnotation[] = [
      {
        type: 'redact', pageIndex: 0, color: '#000000',
        x: 0.1, y: (842 - 720) / 842, width: 0.4, height: 0.05
      },
      {
        type: 'image', pageIndex: 1,
        x: 0.7, y: 0.8, width: 0.1, height: 0.1,
        imagePngBase64: PNG_1X1
      }
    ];

    await annotatePdf(source, output, annotations);
    expect(fs.existsSync(output)).toBe(true);
    const pdfjs = await loadPdfJs();
    // 源文件未被覆盖，仍可提取原始文字
    const srcPdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(source)) }).promise;
    const srcText = (await (await srcPdf.getPage(1)).getTextContent()).items
      .map(item => ('str' in item ? item.str : '')).join('');
    expect(srcText).toContain('SECRET_TOKEN_ALPHA');
    await srcPdf.destroy();

    const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(output)) }).promise;
    try {
      expect(pdf.numPages).toBe(2);
      const p1Text = (await (await pdf.getPage(1)).getTextContent()).items
        .map(item => ('str' in item ? item.str : '')).join('');
      const p2Text = (await (await pdf.getPage(2)).getTextContent()).items
        .map(item => ('str' in item ? item.str : '')).join('');
      expect(p1Text).not.toContain('SECRET_TOKEN_ALPHA');
      expect(p2Text).toContain('PUBLIC_TEXT_BETA');
    } finally {
      await pdf.destroy();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
});

describe('v2.5 阶段 3：本地签名库', () => {
  test('保存、列出、重命名、导入与删除 PNG 签名并拒绝非法图片', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-sigs-'));
    try {
      const saved = saveSignature(dir, '我的签名', `data:image/png;base64,${PNG_1X1}`);
      expect(saved.name).toBe('我的签名');
      expect(listSignatures(dir)).toHaveLength(1);

      const renamed = renameSignature(dir, saved.id, '新印章');
      expect(renamed[0].name).toBe('新印章');

      const src = path.join(dir, 'stamp.png');
      fs.writeFileSync(src, Buffer.from(PNG_1X1, 'base64'));
      const imported = importSignature(dir, src);
      expect(imported.name).toBe('stamp');
      expect(listSignatures(dir)).toHaveLength(2);

      expect(() => saveSignature(dir, 'bad', 'data:image/png;base64,aGVsbG8=')).toThrow(/PNG/);
      expect(deleteSignature(dir, saved.id)).toHaveLength(1);
      expect(listSignatures(dir)[0].id).toBe(imported.id);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
