import * as path from 'path';
import { UserFacingError } from './errors';

/**
 * 校验并拼接保留相对目录后的输出路径，防止路径穿越（../、绝对路径、盘符等）。
 * 返回规范化后的目标目录；非法时抛出 UserFacingError。
 */
export function resolvePreservedOutputDir(outputDir: string, relativeDir: string): string {
  const base = path.resolve(outputDir);
  if (!relativeDir || relativeDir === '.') return base;
  const normalized = relativeDir.replace(/\\/g, '/');
  if (path.isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized) || normalized.includes('\0')) {
    throw new UserFacingError('目录层级不合法，已拒绝');
  }
  const parts = normalized.split('/').filter(Boolean);
  if (parts.some(part => part === '..')) {
    throw new UserFacingError('目录层级包含上级路径，已拒绝');
  }
  const target = path.resolve(base, ...parts);
  const relCheck = path.relative(base, target);
  if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    throw new UserFacingError('目录层级超出目标目录，已拒绝');
  }
  return target;
}
