import { formatBytes } from '../../utils/file';

/** PDF 工具面板共享的纯辅助函数（零行为变更） */
export function splitBaseName(filePath: string): string {
  const name = filePath.split(/[\\/]/).pop() || 'document';
  return name.replace(/\.pdf$/i, '');
}

export { formatBytes };
