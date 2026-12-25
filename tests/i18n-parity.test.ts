import zhCN from '../src/i18n/zh-CN';
import zhTW from '../src/i18n/zh-TW';
import enUS from '../src/i18n/en-US';
import jaJP from '../src/i18n/ja-JP';

const LOCALES: Record<'zh-TW' | 'en-US' | 'ja-JP', Record<string, string>> = {
  'zh-TW': zhTW as unknown as Record<string, string>,
  'en-US': enUS as unknown as Record<string, string>,
  'ja-JP': jaJP as unknown as Record<string, string>
};

/** 提取 {param} 占位符：忽略 {{field}} 这类双花括号模板语法示例 */
function extractPlaceholders(value: string): string[] {
  const names = new Set<string>();
  const re = /(?<!\{)\{([A-Za-z0-9_]+)\}(?!\})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) names.add(m[1]);
  return Array.from(names).sort();
}

describe('v3.5 四语言 i18n 全量一致性守卫', () => {
  const baseKeys = Object.keys(zhCN).sort();
  const base = zhCN as unknown as Record<string, string>;

  test('四语言 Key 集合完全一致、无缺失', () => {
    for (const [locale, dict] of Object.entries(LOCALES)) {
      const keys = Object.keys(dict).sort();
      expect({ locale, missing: baseKeys.filter(k => !keys.includes(k)) }).toEqual({ locale, missing: [] });
      expect({ locale, extra: keys.filter(k => !baseKeys.includes(k)) }).toEqual({ locale, extra: [] });
      expect(keys).toEqual(baseKeys);
    }
  });

  test('所有语言包无空字符串', () => {
    expect(baseKeys.length).toBeGreaterThan(100);
    for (const key of baseKeys) {
      expect({ key, value: base[key] }).toMatchObject({ key, value: expect.stringMatching(/\S/) });
      for (const [locale, dict] of Object.entries(LOCALES)) {
        expect({ locale, key, value: dict[key] })
          .toMatchObject({ locale, key, value: expect.stringMatching(/\S/) });
      }
    }
  });

  test('相同 Key 的 {param} 占位符集合四语完全一致', () => {
    for (const key of baseKeys) {
      const expected = extractPlaceholders(base[key]);
      for (const [locale, dict] of Object.entries(LOCALES)) {
        expect({ locale, key, placeholders: extractPlaceholders(dict[key]) })
          .toEqual({ locale, key, placeholders: expected });
      }
    }
  });

  test('v3.5 新增 UI 关键 Key 四语齐备', () => {
    const required = [
      'pdfBookmarksTab', 'pdfNormalizeTab', 'pdfMergeAutoBookmarks',
      'docToolsTabMailMerge', 'mailMergeTitle', 'mailMergeRun', 'mailMergeSafeHint',
      'docToolsTabDocSearch', 'docSearchTitle', 'docSearchRun', 'docSearchDryRun',
      'docSearchReplaceSafeHint', 'docSearchRunReplace'
    ];
    for (const key of required) {
      expect(baseKeys).toContain(key);
      for (const [locale, dict] of Object.entries(LOCALES)) {
        expect({ locale, key, value: dict[key] }).toMatchObject({ locale, key, value: expect.stringMatching(/\S/) });
      }
    }
  });
});
