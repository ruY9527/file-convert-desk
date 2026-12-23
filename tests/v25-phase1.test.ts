import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  applyRedactions,
  exportRedactedFile,
  isUnsafeRegexPattern,
  RedactRuleConfig,
  scanSensitiveText
} from '../src/converter/redact-service';

const ALL_RULES: RedactRuleConfig = {
  phone: true,
  'id-card': true,
  email: true,
  'bank-card': true,
  ip: true
};

describe('v2.5 阶段 1：离线隐私脱敏服务', () => {
  test('内置规则准确命中手机号、身份证、邮箱、银行卡与 IPv4', () => {
    const text = '联系人 13812345678，身份证 110101199001011234，邮箱 alice@example.com，卡号 6222021234567890123，服务器 192.168.1.100';
    const matches = scanSensitiveText(text, ALL_RULES);
    const byRule = Object.fromEntries(matches.map(m => [m.rule, m]));
    expect(Object.keys(byRule).sort()).toEqual(['bank-card', 'email', 'id-card', 'ip', 'phone']);
    expect(byRule.phone.replacement).toBe('138****5678');
    expect(byRule['id-card'].replacement).toBe('1101**********1234');
    expect(byRule.email.replacement).toBe('a***@example.com');
    expect(byRule['bank-card'].replacement).toBe('***************0123');
    expect(byRule.ip.replacement).toBe('***.***.***.***');
  });

  test('身份证 18 位优先于 16~19 位银行卡规则，不产生重叠命中', () => {
    const text = '身份证：110101199001011234';
    const matches = scanSensitiveText(text, ALL_RULES);
    expect(matches).toHaveLength(1);
    expect(matches[0].rule).toBe('id-card');
  });

  test('自定义关键词与自定义正则均可用，非法正则不抛异常', () => {
    const text = '项目代号 SECRET-42，联系人 13812345678';
    const keyword = scanSensitiveText(text, { ...ALL_RULES, custom: 'SECRET-42' });
    expect(keyword.some(m => m.rule === 'custom' && m.original === 'SECRET-42')).toBe(true);

    const regex = scanSensitiveText(text, { ...ALL_RULES, custom: 'SECRET-\\d+', customIsRegex: true });
    expect(regex.some(m => m.rule === 'custom' && m.original === 'SECRET-42')).toBe(true);

    expect(() => scanSensitiveText(text, { custom: '([', customIsRegex: true })).not.toThrow();
    expect(scanSensitiveText(text, { custom: '([', customIsRegex: true })).toHaveLength(0);
  });

  test('ReDoS 风险正则被特征检测拦截', () => {
    expect(isUnsafeRegexPattern('(a+)+b')).toBe(true);
    expect(isUnsafeRegexPattern('(a|aa)+$')).toBe(true);
    expect(isUnsafeRegexPattern('a{1000,}')).toBe(true);
    expect(isUnsafeRegexPattern('SECRET-\\d+')).toBe(false);
    const text = 'a'.repeat(4000) + '!';
    expect(scanSensitiveText(text, { custom: '(a+)+b', customIsRegex: true })).toHaveLength(0);
  });

  test('applyRedactions 按 start 倒序替换，多条命中无索引错位', () => {
    const text = '手机 13812345678 与 13987654321，邮箱 bob@test.org';
    const matches = scanSensitiveText(text, ALL_RULES);
    expect(matches.length).toBe(3);
    const result = applyRedactions(text, matches);
    expect(result).toBe('手机 138****5678 与 139****4321，邮箱 b***@test.org');
  });

  test('ignored 命中项原样保留，其余项仍正确替换', () => {
    const text = '13812345678 / 13987654321';
    const matches = scanSensitiveText(text, { phone: true });
    expect(matches).toHaveLength(2);
    matches[0].ignored = true;
    expect(applyRedactions(text, matches)).toBe('13812345678 / 139****4321');
  });

  test('过期或越界 matches 不会破坏原文', () => {
    const text = '13812345678';
    const stale = [{ ...scanSensitiveText(text, { phone: true })[0], start: 0, original: '不同文本' }];
    expect(applyRedactions(text, stale)).toBe(text);
    expect(applyRedactions(text, [{ ...stale[0], start: -1, original: '13812345678' }])).toBe(text);
  });

  test('exportRedactedFile 生成副本且绝不覆盖原文件', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-redact-'));
    try {
      const input = path.join(dir, 'sample.txt');
      const original = '手机号 13812345678';
      fs.writeFileSync(input, original, 'utf-8');
      const matches = scanSensitiveText(original, { phone: true });

      const out1 = exportRedactedFile(input, matches, p => fs.readFileSync(p, 'utf-8'));
      expect(out1).toBe(path.join(dir, 'sample-redacted.txt'));
      expect(fs.readFileSync(out1, 'utf-8')).toBe('手机号 138****5678');
      expect(fs.readFileSync(input, 'utf-8')).toBe(original);

      // 再次导出不覆盖已有副本，追加序号
      const out2 = exportRedactedFile(input, matches, p => fs.readFileSync(p, 'utf-8'));
      expect(out2).toBe(path.join(dir, 'sample-redacted (1).txt'));

      // 即便显式传入源文件路径，也强制改为副本
      const out3 = exportRedactedFile(input, matches, p => fs.readFileSync(p, 'utf-8'), input);
      expect(out3).not.toBe(input);
      expect(fs.readFileSync(input, 'utf-8')).toBe(original);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
