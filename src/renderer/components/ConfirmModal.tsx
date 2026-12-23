import React, { useRef } from 'react';
import { useModalA11y } from '../hooks/useModalA11y';
import { useTranslation } from '../../i18n/I18nProvider';

interface ConfirmModalProps {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 通用确认弹窗，复用 useModalA11y 焦点陷阱与 Esc 关闭，替代 window.confirm */
const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  message,
  confirmText,
  cancelText,
  onConfirm,
  onCancel
}) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useModalA11y(ref, onCancel);

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="modal" ref={ref} role="dialog" aria-modal="true" aria-label={title || t('confirmTitle')} tabIndex={-1}>
        {title && <div className="modal-title">{title}</div>}
        <div className="modal-body">{message}</div>
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
            {cancelText || t('cancel')}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={onConfirm}>
            {confirmText || t('confirm')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmModal;
