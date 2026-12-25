import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  applyPreflightSafeFixes,
  countPdfDangerousLinks,
  formatPreflightJson,
  hasPngMetadataChunk,
  hasWebpMetadataChunk,
  runPreflightAudit
} from '../src/converter/preflight-audit';

describe('v4.1 Phase 2: Pre-flight Audit 2.0', () => {
  let tmpDir: string;
  let outDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v41-p2-'));
    outDir = path.join(tmpDir, 'fixed');
    fs.mkdirSync(outDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('检测 PDF 危险外链协议、PNG 元数据块与 WebP 元数据块', () => {
    const fakePdf = Buffer.from('/URI (javascript:alert(1)) /URI (data:text/html,hi)', 'latin1');
    expect(countPdfDangerousLinks(fakePdf)).toBe(2);

    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const textChunkLen = Buffer.alloc(4);
    textChunkLen.writeUInt32BE(4, 0);
    const pngBuf = Buffer.concat([pngSig, textChunkLen, Buffer.from('tEXt'), Buffer.from('abcd'), Buffer.alloc(4)]);
    expect(hasPngMetadataChunk(pngBuf)).toBe(true);

    const webpSize = Buffer.alloc(4);
    webpSize.writeUInt32LE(4, 0);
    const webpBuf = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.from('EXIF'), webpSize, Buffer.from('test')]);
    expect(hasWebpMetadataChunk(webpBuf)).toBe(true);
  });

  test('formatPreflightJson 与 applyPreflightSafeFixes 安全修复副本不覆盖源文件', async () => {
    const csvPath = path.join(tmpDir, 'data.csv');
    const originalCsv = 'name,formula\nAlice,=SUM(A1:A2)\n';
    fs.writeFileSync(csvPath, originalCsv, 'utf-8');

    const report = await runPreflightAudit([csvPath]);
    expect(report.mediumCount).toBeGreaterThan(0);
    const json = JSON.parse(formatPreflightJson(report));
    expect(json.totalFiles).toBe(1);

    const fixSameDir = await applyPreflightSafeFixes([csvPath], tmpDir);
    expect(fixSameDir.errors.length).toBeGreaterThan(0);
    expect(fs.readFileSync(csvPath, 'utf-8')).toBe(originalCsv);

    const fixOut = await applyPreflightSafeFixes([csvPath], outDir);
    expect(fixOut.fixedFiles).toHaveLength(1);
    expect(fs.readFileSync(fixOut.fixedFiles[0], 'utf-8')).toContain("'=SUM(A1:A2)");
    expect(fs.readFileSync(csvPath, 'utf-8')).toBe(originalCsv);
  });
});
