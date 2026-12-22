import type { Locale } from '../types';
import zhCN, { TranslationKey, TranslationSchema } from './zh-CN';
import zhTW from './zh-TW';
import enUS from './en-US';
import jaJP from './ja-JP';

export type { TranslationKey, TranslationSchema };
export type Translator = (key: TranslationKey, params?: Record<string, string | number>) => string;

export const LOCALES: { value: Locale; label: string }[] = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'en-US', label: 'English' },
  { value: 'ja-JP', label: '日本語' }
];

const PACKS: Record<Locale, TranslationSchema> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  'en-US': enUS,
  'ja-JP': jaJP
};

/** 按 Electron app.getLocale() 或浏览器 navigator.language 自动匹配界面语言 */
export function detectLocale(locale: string | undefined): Locale {
  const raw = (locale || '').toLowerCase();
  if (!raw) return 'zh-CN';
  if (raw.startsWith('zh-tw') || raw.startsWith('zh-hk') || raw.startsWith('zh-mo')) return 'zh-TW';
  if (raw.startsWith('zh')) return 'zh-CN';
  if (raw.startsWith('ja')) return 'ja-JP';
  return 'en-US';
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const fallback = zhCN[key] ?? key;
  const template = PACKS[locale]?.[key] ?? fallback;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
}

/** 校验四语言包 key 完整性（供测试与运行时自检） */
export function getMissingKeys(locale: Locale): TranslationKey[] {
  const pack = PACKS[locale] as Record<string, string | undefined>;
  return (Object.keys(zhCN) as TranslationKey[]).filter(key => typeof pack[key] !== 'string');
}
