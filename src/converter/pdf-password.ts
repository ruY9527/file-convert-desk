/** PDF 密码相关错误码，前端据此弹出密码框且不会持久化保存密码 */
export type PdfPasswordCode = 'PASSWORD_REQUIRED' | 'PASSWORD_INCORRECT';

export class PdfPasswordError extends Error {
  readonly userFriendly = true;
  constructor(readonly code: PdfPasswordCode) {
    super(code === 'PASSWORD_REQUIRED'
      ? '这个文件有密码保护，请输入密码'
      : '密码不正确，请重新输入');
    this.name = 'PdfPasswordError';
  }
}

/**
 * 将 pdfjs-dist 抛出的异常归类为密码错误。
 * pdfjs 的 PasswordException 带 code（1=需要密码，2=密码错误），但不同版本字段可能不同，
 * 因此同时兼容错误名与错误文案。
 */
export function classifyPdfPasswordError(error: unknown): PdfPasswordCode | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as { name?: string; code?: number; message?: string };
  const message = candidate.message || '';
  const isPasswordError = candidate.name === 'PasswordException' || /password/i.test(message);
  if (!isPasswordError) return null;

  if (candidate.code === 2 || /invalid|incorrect|wrong|不正确|错误/i.test(message)) {
    return 'PASSWORD_INCORRECT';
  }
  return 'PASSWORD_REQUIRED';
}
