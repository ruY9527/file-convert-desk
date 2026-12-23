import React, { createContext, useCallback, useContext, useState } from 'react';
import ConfirmModal from './ConfirmModal';
import PromptModal from './PromptModal';

interface ConfirmOptions {
  title?: string;
  confirmText?: string;
  cancelText?: string;
}

interface PromptOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
}

interface DialogContextValue {
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>;
  prompt: (options: PromptOptions) => Promise<string | null>;
}

const DialogContext = createContext<DialogContextValue>({
  confirm: () => Promise.resolve(false),
  prompt: () => Promise.resolve(null)
});

interface ConfirmState extends ConfirmOptions {
  message: string;
  resolve: (value: boolean) => void;
}

interface PromptState extends PromptOptions {
  resolve: (value: string | null) => void;
}

/**
 * 非阻塞式确认/输入弹窗服务，替代 window.confirm / window.prompt。
 * 修复 Electron 中 prompt 不可用导致无法保存/重命名预设的问题。
 */
export const DialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [promptState, setPromptState] = useState<PromptState | null>(null);

  const confirm = useCallback((message: string, options: ConfirmOptions = {}) =>
    new Promise<boolean>(resolve => {
      setConfirmState({ ...options, message, resolve });
    }), []);

  const prompt = useCallback((options: PromptOptions) =>
    new Promise<string | null>(resolve => {
      setPromptState({ ...options, resolve });
    }), []);

  const closeConfirm = (value: boolean) => {
    confirmState?.resolve(value);
    setConfirmState(null);
  };
  const closePrompt = (value: string | null) => {
    promptState?.resolve(value);
    setPromptState(null);
  };

  return (
    <DialogContext.Provider value={{ confirm, prompt }}>
      {children}
      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          message={confirmState.message}
          confirmText={confirmState.confirmText}
          cancelText={confirmState.cancelText}
          onConfirm={() => closeConfirm(true)}
          onCancel={() => closeConfirm(false)}
        />
      )}
      {promptState && (
        <PromptModal
          title={promptState.title}
          message={promptState.message}
          defaultValue={promptState.defaultValue}
          placeholder={promptState.placeholder}
          onConfirm={value => closePrompt(value)}
          onCancel={() => closePrompt(null)}
        />
      )}
    </DialogContext.Provider>
  );
};

export function useDialogs(): DialogContextValue {
  return useContext(DialogContext);
}
