import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { getSendToActions, SendToAction } from '../utils/send-to';

export type SendToHandler = (action: SendToAction, filePath: string) => void;

/** 由 App 注入的接力导航回调；未提供 Provider 时菜单不渲染，便于组件独立复用 */
export const SendToContext = createContext<SendToHandler | null>(null);
export const SendToProvider = SendToContext.Provider;

interface SendToMenuProps {
  filePath?: string;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * v3.7 阶段 3：「继续处理 ▾」统一接力菜单。
 * 按文件扩展名推荐下一步工具，点击后由 App 一次性预填目标工具并跳转。
 */
const SendToMenu: React.FC<SendToMenuProps> = ({ filePath, size = 'md', className }) => {
  const { t } = useTranslation();
  const handler = useContext(SendToContext);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!handler || !filePath) return null;
  const actions = getSendToActions(filePath);
  if (actions.length === 0) return null;

  return (
    <div className={`send-to ${className ?? ''}`} ref={rootRef}>
      <button
        type="button"
        className={`btn btn-secondary ${size === 'sm' ? 'btn-sm' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={event => {
          event.stopPropagation();
          setOpen(prev => !prev);
        }}
      >
        {t('sendToButton')} ▾
      </button>
      {open && (
        <div className="send-to-menu" role="menu" aria-label={t('sendToButton')}>
          {actions.map(action => (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              className="send-to-item"
              onClick={event => {
                event.stopPropagation();
                setOpen(false);
                handler(action, filePath);
              }}
            >
              {t(action.labelKey)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default SendToMenu;
