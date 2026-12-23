import { Locale } from '../../types';
import { Translator } from '../../i18n';

/** 历史记录相对时间（1 分钟内显示「刚刚」，30 天内显示相对时长，更早显示本地日期） */
export function formatRelativeTime(
  createdAt: string,
  locale: Locale,
  t: Translator,
  now: number = Date.now()
): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return createdAt;
  const diff = Math.max(0, now - date.getTime());
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return t('timeJustNow');
  if (minutes < 60) return t('timeMinutesAgo', { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('timeHoursAgo', { n: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return t('timeDaysAgo', { n: days });
  return date.toLocaleDateString(locale, { hour12: false });
}

/** hover 展示的精确时间 */
export function formatExactTime(createdAt: string, locale: Locale): string {
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime()) ? createdAt : date.toLocaleString(locale, { hour12: false });
}
