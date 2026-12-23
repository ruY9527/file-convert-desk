import React, { useRef } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { RELEASE_NOTES, ReleaseNote } from '../config/release-notes';
import { Sparkles, X } from './Icons';

interface WhatsNewModalProps {
  version: string;
  onClose: () => void;
}

/** v2.7 阶段 4：新版本亮点弹窗（静态离线配置，接入 useModalA11y） */
const WhatsNewModal: React.FC<WhatsNewModalProps> = ({ version, onClose }) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y(dialogRef, onClose);

  const matched = RELEASE_NOTES.filter(note => note.version === version);
  const display: ReleaseNote[] = matched.length > 0 ? matched : RELEASE_NOTES.slice(0, 1);

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        className="modal whats-new-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('whatsNewTitle', { version })}
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-title"><Sparkles /> {t('whatsNewTitle', { version })}</div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('previewClose')}>
            <X />
          </button>
        </div>
        <div className="modal-body">
          {display.map(note => (
            <div key={note.version} className="whats-new-section">
              <div className="whats-new-meta">v{note.version} · {note.date}</div>
              <ul className="whats-new-list">
                {note.highlights.map((item, index) => <li key={index}>{item}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>{t('whatsNewGotIt')}</button>
        </div>
      </div>
    </div>
  );
};

export default WhatsNewModal;
