/** 可直接展示给用户的错误（无需再包装成通用提示） */
export class UserFacingError extends Error {
  readonly userFriendly = true;
}

/** 目标文件已存在且用户选择“覆盖确认”策略时抛出，由前端弹窗确认后重试 */
export class OverwriteConfirmError extends Error {
  readonly code = 'OVERWRITE_CONFIRM_REQUIRED' as const;
  constructor(readonly candidatePath: string) {
    super(`已存在同名文件：${candidatePath}，是否覆盖？`);
  }
}

export const UNSUPPORTED_DOC_MESSAGE =
  '暂不支持旧版 .doc 二进制格式，请先用 Word/WPS 另存为 .docx 后再转换';
