import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { organizePdf, encryptPdf, decryptPdf } from '../src/converter/pdf-tools';
import { PdfPasswordError } from '../src/converter/pdf-password';

async function createPdf(filePath: string, pageCount: number): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([200, 300]);
    page.drawText(`Page ${i + 1}`, { x: 20, y: 250, size: 16, font });
  }
  fs.writeFileSync(filePath, await doc.save());
}

describe('v2.2 阶段 2：PDF 页面整理与加密/去密码', () => {
  let tmp: string;
  let source: string;

  beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-phase2-'));
    source = path.join(tmp, 'source.pdf');
    await createPdf(source, 4);
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  test('organizePdf 支持重排、叠加旋转与删除', async () => {
    const out = path.join(tmp, 'organized.pdf');
    await organizePdf(source, out, [
      { sourceIndex: 2, rotation: 90 },
      { sourceIndex: 0, rotation: 0 },
      { sourceIndex: 3, rotation: 180 },
      { sourceIndex: 1, rotation: 0, deleted: true }
    ]);
    const doc = await PDFDocument.load(fs.readFileSync(out));
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getPage(0).getRotation().angle).toBe(90);
    expect(doc.getPage(1).getRotation().angle).toBe(0);
    expect(doc.getPage(2).getRotation().angle).toBe(180);
  });

  test('organizePdf 全删/越界/非法角度报错', async () => {
    const out = path.join(tmp, 'bad.pdf');
    await expect(organizePdf(source, out, [0, 1, 2, 3].map(i => ({ sourceIndex: i, rotation: 0, deleted: true }))))
      .rejects.toThrow(/不能删除全部/);
    await expect(organizePdf(source, out, [{ sourceIndex: 9, rotation: 0 }]))
      .rejects.toThrow(/超出/);
    await expect(organizePdf(source, out, [{ sourceIndex: 0, rotation: 45 as any }]))
      .rejects.toThrow(/旋转角度/);
  });

  test('叠加旋转与源页面原有旋转累加', async () => {
    const rotated = path.join(tmp, 'rotated.pdf');
    const origin = await PDFDocument.load(fs.readFileSync(source));
    origin.getPage(0).setRotation(degrees(90));
    fs.writeFileSync(rotated, await origin.save());
    const out = path.join(tmp, 'out.pdf');
    await organizePdf(rotated, out, [{ sourceIndex: 0, rotation: 90 }]);
    const doc = await PDFDocument.load(fs.readFileSync(out));
    expect(doc.getPage(0).getRotation().angle).toBe(180);
  });

  test('encryptPdf 加密后需密码打开，decryptPdf 正确密码可移除密码', async () => {
    const enc = path.join(tmp, 'encrypted.pdf');
    const plain = path.join(tmp, 'plain.pdf');
    await encryptPdf(source, enc, 'secret123');
    const secured = await import('pdf-lib-with-encrypt');
    // 无密码无法打开
    await expect(secured.PDFDocument.load(fs.readFileSync(enc))).rejects.toThrow();
    // 正确密码可读
    const loaded = await secured.PDFDocument.load(fs.readFileSync(enc), { password: 'secret123' });
    expect(loaded.getPageCount()).toBe(4);

    await decryptPdf(enc, plain, 'secret123');
    const reopened = await secured.PDFDocument.load(fs.readFileSync(plain));
    expect(reopened.getPageCount()).toBe(4);
  });

  test('encryptPdf 空密码报错；decryptPdf 错误密码返回 PASSWORD_INCORRECT', async () => {
    const enc = path.join(tmp, 'encrypted.pdf');
    const plain = path.join(tmp, 'plain.pdf');
    await encryptPdf(source, enc, 'secret123');
    await expect(encryptPdf(source, enc, '   ')).rejects.toThrow(/请设置打开密码/);
    await expect(decryptPdf(enc, plain, 'wrong')).rejects.toMatchObject({ code: 'PASSWORD_INCORRECT' });
    await expect(decryptPdf(enc, plain, '')).rejects.toBeInstanceOf(PdfPasswordError);
    expect(fs.existsSync(plain)).toBe(false);
  });

  test('密码不出现在导出文件的明文元数据中', async () => {
    const enc = path.join(tmp, 'encrypted.pdf');
    const password = 'SuperSecretPwd9988';
    await encryptPdf(source, enc, password);
    const raw = fs.readFileSync(enc);
    // 加密字典中可能出现密码哈希，但绝不能出现明文密码字节
    expect(raw.includes(Buffer.from(password, 'utf-8'))).toBe(false);
  });
});
