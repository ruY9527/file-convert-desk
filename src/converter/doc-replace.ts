/**
 * v4.3 阶段 3：跨格式安全批量替换独立入口模块。
 * 保持与 doc-search.ts 原有导出签名 100% 兼容，供新代码按职责直接引用。
 */
export {
  dryRunDocReplace,
  replaceDocumentsInCopy
} from './doc-search';

export type {
  DocReplaceOptions,
  DocReplaceDryRunItem,
  DocReplaceResult
} from './doc-search';

/** HTML 替换文本实体转义（防止注入标记） */
export function escapeHtmlReplacementText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** XML 替换文本实体转义 */
export function escapeXmlReplacementText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
