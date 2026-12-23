import React, { useRef, useState } from 'react';
import { useModalA11y } from '../hooks/useModalA11y';
import { useTranslation } from '../../i18n/I18nProvider';

interface PromptModalProps {
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

/** 通用输入弹窗，修复 Electron 默认不支持 window.prompt 导致无法保存/重命名预设的问题 */
const PromptModal: React.FC<PromptModalProps> = ({
  title,
  message,
  defaultValue = '',
  placeholder,
  onConfirm,
  onCancel
}) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(defaultValue);
  useModalA11y(ref, onCancel);

  const submit = () => {
    const trimmed = value.trim();
    if (trimmed) onConfirm(trimmed);
  };

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="modal" ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="modal-title">{title}</div>
        {message && <div className="modal-body" style={{ marginBottom: '10px' }}>{message}</div>}
        <input
          className="input"
          type="text"
          value={value}
          placeholder={placeholder}
          autoFocus
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') submit();
          }}
        />
        <div className="modal-actions" style={{ marginTop: '16px' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
            {t('cancel')}
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!value.trim()} onClick={submit}>
            {t('confirm')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PromptModal;
