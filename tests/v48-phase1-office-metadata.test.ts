import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import { inspectOfficeMetadata, stripOfficeMetadata } from '../src/converter/office-metadata';
import { runPreflightAudit } from '../src/converter/preflight-audit';

describe('v4.8 Phase 1: Office / EPUB Metadata Inspector & Privacy Cleaner', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v48-p1-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function makeSampleDocx(filePath: string) {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types></Types>');
    zip.file('docProps/core.xml', '<cp:coreProperties><dc:creator>Alice</dc:creator><cp:lastModifiedBy>Bob</cp:lastModifiedBy><dc:title>Secret Spec</dc:title></cp:coreProperties>');
    zip.file('docProps/app.xml', '<Properties><Company>Acme Corp</Company></Properties>');
    zip.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>');
    fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
  }

  test('读取并清空 DOCX 隐藏元数据，且拒绝覆盖源文件', async () => {
    const src = path.join(tmpDir, 'spec.docx');
    const dst = path.join(tmpDir, 'spec-clean.docx');
    await makeSampleDocx(src);

    const before = await inspectOfficeMetadata(src);
    expect(before.creator).toBe('Alice');
    expect(before.lastModifiedBy).toBe('Bob');
    expect(before.company).toBe('Acme Corp');

    await expect(stripOfficeMetadata(src, src)).rejects.toThrow();

    const auditBefore = await runPreflightAudit([src]);
    expect(auditBefore.findings.some(f => f.code === 'office-metadata')).toBe(true);

    const stripRes = await stripOfficeMetadata(src, dst);
    expect(stripRes.removedFields).toEqual(expect.arrayContaining(['creator', 'lastModifiedBy', 'company']));

    const after = await inspectOfficeMetadata(dst);
    expect(after.populatedFields).toHaveLength(0);
    // 源文件未被修改
    expect((await inspectOfficeMetadata(src)).creator).toBe('Alice');
  });
});
