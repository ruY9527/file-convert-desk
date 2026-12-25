import React, { useCallback, useRef } from 'react';
import { FileFormat } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { FORMAT_NAMES } from '../utils/file';
import { X } from './Icons';
import { formatShortcutDisplay, getEffectiveShortcuts } from '../utils/shortcuts';

interface HelpModalProps {
  outputFormats: FileFormat[];
  customShortcuts?: Record<string, string>;
  onOpenWhatsNew?: () => void;
  onOpenDocs?: () => void;
  onClose: () => void;
}

/** v4.3 帮助弹窗：动态展示生效的自定义快捷键 */
const HelpModal: React.FC<HelpModalProps> = ({ outputFormats, customShortcuts, onOpenWhatsNew, onOpenDocs, onClose }) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement>(null);
  const handleClose = useCallback(() => onClose(), [onClose]);
  useModalA11y(dialogRef, handleClose);

  const active = getEffectiveShortcuts(customShortcuts);
  const rows: { keys: string; label: string }[] = [
    { keys: formatShortcutDisplay(active.commandPalette), label: t('shortcutCommandPalette') },
    { keys: 'Ctrl / ⌘ + 1 ~ 6', label: t('shortcutSwitchNav') },
    { keys: formatShortcutDisplay(active.openSettings), label: t('shortcutSettings') },
    { keys: formatShortcutDisplay(active.toggleSidebar), label: t('shortcutToggleSidebar') },
    { keys: formatShortcutDisplay(active.addFiles), label: t('shortcutAddFiles') },
    { keys: formatShortcutDisplay(active.pasteClipboard), label: t('shortcutPasteClipboard') },
    { keys: formatShortcutDisplay(active.startConvert), label: t('shortcutStartConvert') },
    { keys: 'Esc', label: t('shortcutCloseModal') }
  ];

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        className="modal help-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('helpShortcut')}
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-title">{t('helpShortcut')}</div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('previewClose')}>
            <X />
          </button>
        </div>
        <div className="modal-body">
          <div className="help-section-title">{t('shortcutTableTitle')}</div>
          <table className="shortcut-table">
            <tbody>
              {rows.map(row => (
                <tr key={row.keys}>
                  <td><kbd>{row.keys}</kbd></td>
                  <td>{row.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="help-formats">
            <strong>{t('formatSupport')}</strong>：{outputFormats.map(f => FORMAT_NAMES[f]).join('、')}
          </div>
          <div className="help-whats-new">
            {onOpenDocs && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenDocs}>
                {t('docsTitle')}
              </button>
            )}
            {onOpenWhatsNew && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenWhatsNew}>
                {t('whatsNewViewLog')}
              </button>
            )}
          </div>
          <div className="help-footer">{t('appSubtitle')}</div>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>{t('confirm')}</button>
        </div>
      </div>
    </div>
  );
};

export default HelpModal;
