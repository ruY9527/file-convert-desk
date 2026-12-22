/**
 * 转义 Markdown 表格单元格内容：竖线会破坏列结构，换行会使表格错位。
 * 竖线转义为 \|，换行/制表符合并为空格。
 */
export function escapeTableCell(text: string): string {
  return text
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .replace(/\t/g, ' ')
    .trim();
}

/** 按 Markdown 表格语法拼接一行单元格 */
export function buildTableRow(cells: string[]): string {
  return `| ${cells.map(escapeTableCell).join(' | ')} |`;
}
