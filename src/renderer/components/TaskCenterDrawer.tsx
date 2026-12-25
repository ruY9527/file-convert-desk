import React, { useRef, useState } from 'react';
import type { ConversionJob, JobQueueSnapshot, JobSource, JobStatus } from '../../main/job-queue';
import { useTranslation } from '../../i18n/I18nProvider';
import SendToMenu from './SendToMenu';
import { useModalA11y } from '../hooks/useModalA11y';
import type { JobQueueActions } from '../hooks/useJobQueue';
import { FORMAT_NAMES } from '../utils/file';
import {
  Alert, ArrowUp, Check, Clock, Convert, ExternalLink, FolderOpen, Refresh, X
} from './Icons';

type FilterKey = 'all' | 'running' | 'pending' | 'completed' | 'failed';

interface TaskCenterDrawerProps {
  snapshot: JobQueueSnapshot;
  actions: JobQueueActions;
  onClose: () => void;
}

const SOURCE_LABEL: Record<JobSource, 'taskSourceManual' | 'taskSourceWatchFolder' | 'taskSourceScheduler' | 'taskSourceProject' | 'taskSourceMiniWindow'> = {
  manual: 'taskSourceManual',
  'watch-folder': 'taskSourceWatchFolder',
  scheduler: 'taskSourceScheduler',
  project: 'taskSourceProject',
  'mini-window': 'taskSourceMiniWindow'
};

function StatusIcon({ status }: { status: JobStatus }) {
  switch (status) {
    case 'completed': return <Check size={15} />;
    case 'failed': return <Alert size={15} />;
    case 'cancelled': return <X size={15} />;
    case 'pending': return <Clock size={15} />;
    default: return <Convert size={15} />;
  }
}

function formatElapsed(job: ConversionJob): string {
  const start = job.startedAt ?? job.createdAt;
  const end = job.finishedAt ?? Date.now();
  const sec = Math.max(0, Math.round((end - start) / 1000));
  return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${sec % 60}s`;
}

const formatLabel = (job: ConversionJob): string => {
  const ext = job.inputPath.split('.').pop()?.toLowerCase() as keyof typeof FORMAT_NAMES | undefined;
  const src = (ext && FORMAT_NAMES[ext]) || ext?.toUpperCase() || '?';
  return `${src} → ${FORMAT_NAMES[job.options.targetFormat] || job.options.targetFormat}`;
};

/** v3.2 全局任务中心：右侧滑出抽屉，复用 useModalA11y（Esc + 焦点陷阱） */
const TaskCenterDrawer: React.FC<TaskCenterDrawerProps> = ({ snapshot, actions, onClose }) => {
  const { t } = useTranslation();
  const drawerRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [expandedError, setExpandedError] = useState<Record<string, boolean>>({});
  useModalA11y(drawerRef, onClose);

  const { jobs, paused, counts } = snapshot;
  const filtered = jobs.filter(job => {
    switch (filter) {
      case 'running': return job.status === 'running';
      case 'pending': return job.status === 'pending';
      case 'completed': return job.status === 'completed';
      case 'failed': return job.status === 'failed' || job.status === 'cancelled';
      default: return true;
    }
  });

  const tabs: { key: FilterKey; label: string }[] = [
    { key: 'all', label: t('taskCenterFilterAll') },
    { key: 'running', label: t('taskCenterFilterRunning') },
    { key: 'pending', label: t('taskCenterFilterPending') },
    { key: 'completed', label: t('taskCenterFilterCompleted') },
    { key: 'failed', label: t('taskCenterFilterFailed') }
  ];

  const hasFinished = counts.completed + counts.failed + counts.cancelled > 0;

  return (
    <div className="drawer-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="task-drawer" ref={drawerRef} role="dialog" aria-modal="true" aria-label={t('taskCenterTitle')} tabIndex={-1}>
        <div className="task-drawer-header">
          <div className="task-drawer-title-group">
            <h3>{t('taskCenterTitle')}</h3>
            <span className="task-drawer-stats">
              {t('taskCenterRunning')} {counts.running} · {t('taskCenterPending')} {counts.pending} · {t('taskCenterCompleted')} {counts.completed}
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('previewClose')} title={t('previewClose')}>
            <X size={16} />
          </button>
        </div>

        <div className="task-drawer-controls">
          <button
            type="button"
            className={`btn btn-sm ${paused ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => void (paused ? actions.resume() : actions.pause())}
          >
            {paused ? t('taskCenterResume') : t('taskCenterPause')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={counts.pending === 0}
            onClick={() => void actions.cancelPending()}
          >
            {t('taskCenterCancelPending')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!hasFinished}
            onClick={() => void actions.clearFinished()}
          >
            {t('taskCenterClearFinished')}
          </button>
        </div>

        <div className="task-drawer-tabs" role="tablist">
          {tabs.map(item => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={filter === item.key}
              className={`task-drawer-tab ${filter === item.key ? 'active' : ''}`}
              onClick={() => setFilter(item.key)}
            >{item.label}</button>
          ))}
        </div>

        <div className="task-drawer-list">
          {filtered.length === 0 ? (
            <div className="task-drawer-empty">
              <Convert size={28} />
              <span>{t('taskCenterEmpty')}</span>
            </div>
          ) : (
            filtered.map(job => {
              const fileName = job.inputPath.split(/[\\/]/).pop() || job.inputPath;
              const showError = expandedError[job.id] === true;
              return (
                <div key={job.id} className={`task-card task-card-${job.status}`}>
                  <div className="task-card-row1">
                    <span className={`task-status-icon task-status-${job.status}`}><StatusIcon status={job.status} /></span>
                    <span className="task-card-name" title={job.inputPath}>{fileName}</span>
                    <span className="task-source-badge">{t(SOURCE_LABEL[job.source])}</span>
                  </div>
                  <div className="task-card-row2">
                    <span className="task-card-route">{formatLabel(job)}</span>
                    {job.message && <span className="task-card-message" title={job.message}>{job.message}</span>}
                    <span className="task-card-elapsed">{formatElapsed(job)}</span>
                  </div>
                  {job.status === 'running' && (
                    <div className="task-progress-track">
                      <div className="task-progress-fill" style={{ width: `${Math.max(0, Math.min(100, job.progress))}%` }} />
                    </div>
                  )}
                  {showError && job.error && (
                    <div className="task-card-error">{job.error}</div>
                  )}
                  <div className="task-card-actions">
                    {job.status === 'pending' && (
                      <>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void actions.moveFront(job.id)}>
                          <ArrowUp size={13} /> {t('taskActionMoveFront')}
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void actions.cancel(job.id)}>
                          {t('taskActionCancel')}
                        </button>
                      </>
                    )}
                    {job.status === 'running' && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void actions.cancel(job.id)}>
                        {t('taskActionCancel')}
                      </button>
                    )}
                    {job.status === 'completed' && job.outputPath && (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void window.electronAPI?.openFile(job.outputPath!)}
                        ><ExternalLink size={13} /> {t('taskActionOpenFile')}</button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void window.electronAPI?.showItemInFolder(job.outputPath!)}
                        ><FolderOpen size={13} /> {t('taskActionLocateFolder')}</button>
                        <SendToMenu filePath={job.outputPath} size="sm" />
                      </>
                    )}
                    {(job.status === 'failed' || job.status === 'cancelled') && (
                      <>
                        {job.error && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setExpandedError(prev => ({ ...prev, [job.id]: !prev[job.id] }))}
                          >{t('taskActionErrorDetail')}</button>
                        )}
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => void actions.retry(job.id)}>
                          <Refresh size={13} /> {t('taskActionRetry')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default TaskCenterDrawer;
