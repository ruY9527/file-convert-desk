import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { countKeywordHits, countSecretLeaks, runPreflightAudit } from '../src/converter/preflight-audit';

describe('v4.4 Phase 2: Pre-flight Industry Profiles & Custom Keywords', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v44-p2-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('dev-secrets 模板检出模拟 API Key 与私钥头', async () => {
    const sample = path.join(tmpDir, 'config.txt');
    const fakeKey = ['sk', '1234567890abcdefghijklmnop'].join('-');
    fs.writeFileSync(sample, `OPENAI_API_KEY=${fakeKey}\n-----BEGIN RSA PRIVATE KEY-----\n`, 'utf-8');
    expect(countSecretLeaks(fs.readFileSync(sample, 'utf-8'))).toBe(2);

    const report = await runPreflightAudit([sample], { profile: 'dev-secrets' });
    expect(report.profile).toBe('dev-secrets');
    expect(report.findings.some(f => f.code === 'secret-leak' && f.severity === 'high')).toBe(true);
  });

  test('legal 模板与自定义敏感词命中准确且大小写不敏感', async () => {
    const sample = path.join(tmpDir, 'contract.md');
    fs.writeFileSync(sample, '本文件为 confidential 资料，包含项目代号 ProjectTitan。\n', 'utf-8');
    expect(countKeywordHits('A b a', ['a'])).toEqual([{ keyword: 'a', count: 2 }]);

    const report = await runPreflightAudit([sample], {
      profile: 'legal',
      customKeywords: ['ProjectTitan']
    });
    expect(report.findings.some(f => f.code === 'custom-keyword')).toBe(true);
    const finding = report.findings.find(f => f.code === 'custom-keyword');
    expect(finding?.message).toContain('CONFIDENTIAL');
    expect(finding?.message).toContain('ProjectTitan');
  });
});
