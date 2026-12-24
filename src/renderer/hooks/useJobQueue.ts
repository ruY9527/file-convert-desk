import { useCallback, useEffect, useMemo, useState } from 'react';
import type { JobQueueSnapshot } from '../../main/job-queue';

export interface JobQueueActions {
  cancel(jobId: string): Promise<boolean | undefined>;
  moveFront(jobId: string): Promise<boolean | undefined>;
  retry(jobId: string): Promise<boolean | undefined>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  cancelPending(): Promise<number | undefined>;
  clearFinished(): Promise<number | undefined>;
}

export const EMPTY_JOB_SNAPSHOT: JobQueueSnapshot = {
  jobs: [],
  paused: false,
  counts: { running: 0, pending: 0, completed: 0, failed: 0, cancelled: 0 }
};

/** 订阅主进程 jobs-snapshot 推送，提供全局任务中心所需快照与操作 */
export function useJobQueue() {
  const [snapshot, setSnapshot] = useState<JobQueueSnapshot>(EMPTY_JOB_SNAPSHOT);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.jobsList()
      .then(next => { if (next) setSnapshot(next); })
      .catch(() => { /* 首次快照失败时保留空态 */ });
    window.electronAPI.onJobsSnapshot(next => setSnapshot(next));
    return () => window.electronAPI?.removeJobsSnapshotListener();
  }, []);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const actions = useMemo<JobQueueActions>(() => ({
    cancel: async jobId => window.electronAPI?.jobsCancel(jobId),
    moveFront: async jobId => window.electronAPI?.jobsMoveFront(jobId),
    retry: async jobId => window.electronAPI?.jobsRetry(jobId),
    pause: async () => { await window.electronAPI?.jobsPause(); },
    resume: async () => { await window.electronAPI?.jobsResume(); },
    cancelPending: async () => window.electronAPI?.jobsCancelPending(),
    clearFinished: async () => window.electronAPI?.jobsClearFinished()
  }), []);

  return { snapshot, actions, drawerOpen, openDrawer, closeDrawer, setDrawerOpen };
}
