import type { MouseEvent } from 'react';

/**
 * 纯 CSS 变量驱动的卡片鼠标微光边框：只更新 --mx / --my，不触发重排。
 * 配合 .spotlight 类使用；在 prefers-reduced-motion 下由 CSS 关闭过渡。
 */
export function spotlightMove(event: MouseEvent<HTMLElement>): void {
  const el = event.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${event.clientX - rect.left}px`);
  el.style.setProperty('--my', `${event.clientY - rect.top}px`);
}

export function spotlightLeave(event: MouseEvent<HTMLElement>): void {
  const el = event.currentTarget;
  el.style.setProperty('--mx', '-999px');
  el.style.setProperty('--my', '-999px');
}
