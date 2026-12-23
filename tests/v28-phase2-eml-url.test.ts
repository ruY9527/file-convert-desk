import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  validateUrlProtocol, isBlockedIpv4, isBlockedIpv6, isBlockedHostname,
  extractArticleHtml, UrlFetchError
} from '../src/main/url-fetcher';
import {
  buildEmlHtml, safeAttachmentName, parseEmlFile, exportEmlAttachments
} from '../src/converter/eml-converter';
import { FileConverter, SUPPORTED_EXTENSIONS } from '../src/converter';

describe('URL 协议与内网阻断', () => {
  test('仅允许 http/https，拒绝 file:// 等危险协议', () => {
    expect(validateUrlProtocol('https://example.com/a').protocol).toBe('https:');
    expect(validateUrlProtocol('http://example.com').protocol).toBe('http:');
    expect(() => validateUrlProtocol('file:///etc/passwd')).toThrow(UrlFetchError);
    expect(() => validateUrlProtocol('ftp://example.com')).toThrow(UrlFetchError);
    expect(() => validateUrlProtocol('data:text/html,<script>')).toThrow(UrlFetchError);
    expect(() => validateUrlProtocol('javascript:alert(1)')).toThrow(UrlFetchError);
    expect(() => validateUrlProtocol('')).toThrow(UrlFetchError);
  });

  test('阻断 localhost、回环与私有网段 IPv4/IPv6', () => {
    expect(isBlockedHostname('localhost')).toBe(true);
    expect(isBlockedHostname('foo.localhost')).toBe(true);
    expect(isBlockedHostname('127.0.0.1')).toBe(true);
    expect(isBlockedHostname('10.1.2.3')).toBe(true);
    expect(isBlockedHostname('192.168.1.1')).toBe(true);
    expect(isBlockedHostname('169.254.169.254')).toBe(true);
    expect(isBlockedHostname('172.16.0.1')).toBe(true);
    expect(isBlockedHostname('100.64.0.1')).toBe(true);
    expect(isBlockedHostname('::1')).toBe(true);
    expect(isBlockedHostname('[::1]')).toBe(true);
    expect(isBlockedHostname('fe80::1')).toBe(true);
    expect(isBlockedHostname('fd00::1')).toBe(true);
    expect(isBlockedHostname('[::ffff:127.0.0.1]')).toBe(true);
    expect(isBlockedHostname('example.com')).toBe(false);
    expect(isBlockedIpv4('8.8.8.8')).toBe(false);
    expect(isBlockedIpv6('2606:4700::1111')).toBe(false);
  });

  test('正文提取移除噪声节点并保留 article 与标题', () => {
    const raw = `<html><head><title>示例文章</title><style>p{color:red}</style></head>
      <body><nav>菜单</nav><article><h1>标题</h1><p>正文内容</p><script>alert(1)</script></article>
      <footer>页脚</footer></body></html>`;
    const { title, html } = extractArticleHtml(raw);
    expect(title).toBe('示例文章');
    expect(html).toContain('正文内容');
    expect(html).not.toContain('alert(1)');
    expect(html).not.toContain('菜单');
    expect(html).not.toContain('页脚');
  });
});

describe('.eml 邮件离线解析与归档', () => {
  const sampleEml = [
    'From: Alice <alice@example.com>',
    'To: Bob <bob@example.com>',
    'Cc: Carol <carol@example.com>',
    'Subject: 季度报告',
    'Date: Wed, 23 Dec 2026 10:00:00 +0800',
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    '<html><body><h1>报告</h1><p>正文<script>alert(1)</script></p></body></html>'
  ].join('\r\n');

  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v28-eml-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  test('解析邮件头、清洗脚本并生成规范化 HTML', async () => {
    const emlPath = path.join(dir, 'mail.eml');
    fs.writeFileSync(emlPath, sampleEml, 'utf-8');
    const parsed = await parseEmlFile(emlPath);
    expect(parsed.subject).toBe('季度报告');
    expect(parsed.from).toContain('alice@example.com');
    expect(parsed.to).toContain('bob@example.com');
    expect(parsed.cc).toContain('carol@example.com');
    expect(parsed.html).toContain('季度报告');
    expect(parsed.html).not.toContain('alert(1)');
    expect(parsed.html).toContain('<table class="eml-header">');
  });

  test('附件文件名清洗防路径穿越', () => {
    expect(safeAttachmentName('../../etc/passwd')).toBe('passwd');
    expect(safeAttachmentName('C:\\secret\\report.pdf')).toBe('report.pdf');
    expect(safeAttachmentName('..')).toBe('attachment');
  });

  test('规范化 HTML 卡片含全部头字段与附件清单', () => {
    const html = buildEmlHtml(
      { subject: '主题', from: 'a@b.com', to: 'c@d.com', cc: '', date: '2026' },
      '<p>正文</p>',
      [{ filename: 'a.pdf', contentType: 'application/pdf', size: 12 }]
    );
    expect(html).toContain('<th>主题</th><td>主题</td>');
    expect(html).toContain('a.pdf');
    expect(html).toContain('<p>正文</p>');
  });

  test('.eml 接入现有转换管线输出合法 PDF（%PDF-）', async () => {
    const emlPath = path.join(dir, 'mail.eml');
    fs.writeFileSync(emlPath, sampleEml, 'utf-8');
    let renderedHtml = '';
    const converter = new FileConverter(async html => {
      renderedHtml = html;
      return Buffer.from(`%PDF-1.4\n${html.length}`, 'utf-8');
    });
    const result = await converter.convert(emlPath, { targetFormat: 'pdf', outputDir: dir });
    expect(result.success).toBe(true);
    const content = fs.readFileSync(result.outputPath!);
    expect(content.subarray(0, 5).toString()).toBe('%PDF-');
    expect(renderedHtml).toContain('季度报告');
  });

  test('SUPPORTED_EXTENSIONS 含 .eml 与 .zip 无关的安全边界', () => {
    expect(SUPPORTED_EXTENSIONS).toContain('.eml');
  });
});

describe('附件安全导出', () => {
  test('导出附件到 *_attachments/ 且不越界', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v28-att-'));
    try {
      const boundary = '----fcd-boundary';
      const eml = [
        'From: a@example.com',
        'To: b@example.com',
        'Subject: 附件测试',
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset="utf-8"',
        '',
        '正文',
        `--${boundary}`,
        'Content-Type: application/pdf',
        'Content-Disposition: attachment; filename="../../safe.pdf"',
        'Content-Transfer-Encoding: base64',
        '',
        'JVBERi0xLjQ=',
        `--${boundary}--`
      ].join('\r\n');
      const emlPath = path.join(dir, 'with-att.eml');
      fs.writeFileSync(emlPath, eml, 'utf-8');
      const written = await exportEmlAttachments(emlPath, path.join(dir, 'with-att_attachments'));
      expect(written).toHaveLength(1);
      expect(path.basename(written[0])).toBe('safe.pdf');
      expect(fs.readFileSync(written[0]).subarray(0, 5).toString()).toBe('%PDF-');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
