/**
 * 关键 IPC 入参运行时校验：仅拦截明显非法输入，不改变任何合法输入的行为。
 */
import * as fs from 'fs';

export function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} 不能为空`);
  }
  return value;
}

export function assertEnum<T extends string | number>(value: unknown, allowed: readonly T[], label: string): T {
  if (!allowed.includes(value as T)) {
    throw new Error(`${label} 不是受支持的取值`);
  }
  return value as T;
}

export function assertExistingFile(filePath: unknown, label: string): string {
  const checked = assertNonEmptyString(filePath, label);
  try {
    if (!fs.statSync(checked).isFile()) throw new Error('not a file');
  } catch {
    throw new Error(`${label} 对应的文件不存在`);
  }
  return checked;
}

export function assertObject<T extends object>(value: unknown, label: string): T {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} 格式无效`);
  }
  return value as T;
}
