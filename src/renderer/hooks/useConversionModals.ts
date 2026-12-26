import { useCallback, useRef, useState } from 'react';
import type { AppSettings } from '../../types';

export interface PasswordRequest {
  fileName: string;
  error?: string;
  resolve: (password: string | null) => void;
}

export interface AiDiffRequest {
  before: string;
  after: string;
  outputPath: string;
  resolve: (accepted: boolean) => void;
}

const AI_TEXT_EXTENSIONS = ['.md', '.markdown', '.txt', '.html', '.htm', '.csv'];

/** v5.3 阶段 1：从 useConversion.ts 拆出的密码询问与 AI Diff 确认子 Hook */
export function useConversionModals(aiConfig: AppSettings['aiConfig']) {
  const [passwordRequest, setPasswordRequest] = useState<PasswordRequest | null>(null);
  const [aiDiffRequest, setAiDiffRequest] = useState<AiDiffRequest | null>(null);

  const passwordRequestRef = useRef<PasswordRequest | null>(null);
  const aiDiffRequestRef = useRef<AiDiffRequest | null>(null);

  const requestPassword = useCallback((fileName: string, error?: string) => new Promise<string | null>((resolve) => {
    const previous = passwordRequestRef.current;
    if (previous) previous.resolve(null);
    const request: PasswordRequest = { fileName, error, resolve };
    passwordRequestRef.current = request;
    setPasswordRequest(request);
  }), []);

  const handlePasswordSubmit = useCallback((password: string) => {
    const request = passwordRequestRef.current;
    passwordRequestRef.current = null;
    setPasswordRequest(null);
    request?.resolve(password);
  }, []);

  const handlePasswordCancel = useCallback(() => {
    const request = passwordRequestRef.current;
    passwordRequestRef.current = null;
    setPasswordRequest(null);
    request?.resolve(null);
  }, []);

  const requestAiDiff = useCallback((before: string, after: string, outputPath: string) =>
    new Promise<boolean>((resolve) => {
      const previous = aiDiffRequestRef.current;
      if (previous) previous.resolve(false);
      const request: AiDiffRequest = { before, after, outputPath, resolve };
      aiDiffRequestRef.current = request;
      setAiDiffRequest(request);
    }), []);

  const handleAiDiffApply = useCallback(() => {
    const request = aiDiffRequestRef.current;
    aiDiffRequestRef.current = null;
    setAiDiffRequest(null);
    request?.resolve(true);
  }, []);

  const handleAiDiffKeep = useCallback(() => {
    const request = aiDiffRequestRef.current;
    aiDiffRequestRef.current = null;
    setAiDiffRequest(null);
    request?.resolve(false);
  }, []);

  const runAiPostProcess = useCallback(async (outputPath: string) => {
    if (!window.electronAPI || !aiConfig.enabled || aiConfig.tasks.length === 0) return;
    const ext = outputPath.slice(outputPath.lastIndexOf('.')).toLowerCase();
    if (!AI_TEXT_EXTENSIONS.includes(ext)) return;
    try {
      const diff = await window.electronAPI.aiRunTask(outputPath, aiConfig.tasks[0]);
      if (!diff || diff.after === diff.before) return;
      const accepted = await requestAiDiff(diff.before, diff.after, diff.outputPath);
      if (accepted) {
        await window.electronAPI.aiApplyResult(diff.outputPath, diff.after);
      }
    } catch (error) {
      console.error('AI 后处理失败:', error);
    }
  }, [aiConfig, requestAiDiff]);

  return {
    passwordRequest,
    aiDiffRequest,
    requestPassword,
    handlePasswordSubmit,
    handlePasswordCancel,
    handleAiDiffApply,
    handleAiDiffKeep,
    runAiPostProcess
  };
}
