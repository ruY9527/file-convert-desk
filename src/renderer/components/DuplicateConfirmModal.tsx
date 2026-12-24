import React, { useRef, useState } from 'react';
import type { DuplicateCheckResult } from '../../main/duplicate-check';
import type { JobSource } from '../../main/job-queue';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { Alert, ExternalLink, History, X } from './Icons';

interface DuplicateConfirmModalProps {
  checks: DuplicateCheckResult[];
  onClose: () => void;
  onViewCenter: () => void;
  onSkip: (dontWarnCompleted: boolean) => void;
  onForce: (dontWarnCompleted: boolean) => void;
}

const fileNameOf = (inputPath: string): string => inputPath.split(/[\\/]/).pop() || inputPath;

const SOURCE_KEY: Record<JobSource, 'taskSourceManual' | 'taskSourceWatchFolder' | 'taskSourceScheduler' | 'taskSourceProject' | 'taskSourceMiniWindow'> = {
  manual: 'taskSourceManual',
  'watch-folder': 'taskSourceWatchFolder',
  scheduler: 'taskSourceScheduler',
  project: 'taskSourceProject',
  'mini-window': 'taskSourceMiniWindow'
};

/** v3.2 重复转换汇总弹窗：进行中强提醒 + 近期已完成未改软提醒，一次汇总绝不逐条连弹 */
const DuplicateConfirmModal: React.FC<DuplicateConfirmModalProps> = ({
  checks, onClose, onViewCenter, onSkip, onForce
}) => {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement>(null);
  const [dontWarnCompleted, setDontWarnCompleted] = useState(false);
  useModalA11y(modalRef, onClose);

  const activeItems = checks.filter(item => item.status === 'active');
  const completedItems = checks.filter(item => item.status === 'recent-completed');

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal dup-modal" ref={modalRef} role="dialog" aria-modal="true" aria-label={t('dupModalTitle')} tabIndex={-1}>
        <div className="task-drawer-header" style={{ padding: '0 0 12px' }}>
          <div className="task-drawer-title-group">
            <h3 className="modal-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Alert size={17} /> {t('dupModalTitle')}
            </h3>
            <span className="task-drawer-stats">{t('dupModalDesc')}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('previewClose')} title={t('previewClose')}>
            <X size={16} />
          </button>
        </div>

        <div className="dup-modal-groups">
          {activeItems.length > 0 && (
            <div>
              <div className="dup-group-title">{t('dupModalActiveGroup', { count: activeItems.length })}</div>
              <ul className="dup-group-list">
                {activeItems.map(item => (
                  <li key={item.inputPath} className="dup-item" title={item.inputPath}>
                    <span className="dup-item-name">{fileNameOf(item.inputPath)}</span>
                    {item.activeJob && <span className="task-source-badge">{t(SOURCE_KEY[item.activeJob.source])}</span>}
                    <span className="dup-item-meta">{item.activeJob?.progress ?? 0}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {completedItems.length > 0 && (
            <div>
              <div className="dup-group-title">{t('dupModalCompletedGroup', { count: completedItems.length })}</div>
              <ul className="dup-group-list">
                {completedItems.map(item => (
                  <li key={item.inputPath} className="dup-item" title={item.inputPath}>
                    <History size={14} />
                    <span className="dup-item-name">{fileNameOf(item.inputPath)}</span>
                    {item.recentEntry?.outputPath && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void window.electronAPI?.openFile(item.recentEntry!.outputPath!)}
                      ><ExternalLink size={12} /> {t('taskActionOpenFile')}</button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <label className="dup-modal-checkbox">
          <input
            type="checkbox"
            checked={dontWarnCompleted}
            onChange={e => setDontWarnCompleted(e.target.checked)}
          />
          <span>{t('dupModalSuppressWarn')}</span>
        </label>

        <div className="dup-modal-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onViewCenter}>
            {t('dupModalViewCenter')}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onSkip(dontWarnCompleted)}>
            {t('dupModalSkip')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onForce(dontWarnCompleted)}>
            {t('dupModalForce')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default DuplicateConfirmModal;
