import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { generatePdfCoverAndToc } from '../src/converter/pdf-cover-toc';

describe('v4.8 Phase 2: PDF Cover & Clickable TOC Generator', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v48-p2-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('生成 A4 封面页与带 /Link 跳转注解的目录页并正确偏移页码', async () => {
    const src = path.join(tmpDir, 'body.pdf');
    const dst = path.join(tmpDir, 'with-cover-toc.pdf');
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    doc.addPage([595, 842]);
    doc.addPage([595, 842]);
    fs.writeFileSync(src, await doc.save());

    const res = await generatePdfCoverAndToc({
      inputPath: src,
      outputPath: dst,
      cover: { title: 'Annual Report', subtitle: 'FY2026', author: 'Finance', date: '2026-12-25' },
      toc: {
        heading: 'Contents',
        entries: [
          { title: 'Chapter 1 Overview', page: 1, level: 1 },
          { title: 'Chapter 2 Details', page: 2, level: 2 }
        ]
      }
    });

    expect(res.addedCoverPages).toBe(1);
    expect(res.addedTocPages).toBe(1);
    expect(res.totalPages).toBe(5);
    expect(res.tocLinkCount).toBe(2);

    const outDoc = await PDFDocument.load(fs.readFileSync(dst));
    expect(outDoc.getPageCount()).toBe(5);
    const tocAnnots = outDoc.getPage(1).node.lookup(PDFName.of('Annots'));
    expect(tocAnnots).toBeDefined();
  });
});
