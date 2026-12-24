import React from 'react';
import type { JobQueueSnapshot } from '../../main/job-queue';
import { useTranslation } from '../../i18n/I18nProvider';
import {
  Convert, Toolbox, DocTools, History, Zap, Settings, Sun, Moon, Help, PanelLeft
} from './Icons';

export type NavKey = 'convert' | 'pdf-toolbox' | 'doc-tools' | 'history' | 'automation' | 'settings';
export const NAV_ORDER: NavKey[] = ['convert', 'pdf-toolbox', 'doc-tools', 'history', 'automation', 'settings'];

interface SidebarProps {
  activeNav: NavKey;
  onNavChange: (nav: NavKey) => void;
  themeMode: 'system' | 'light' | 'dark';
  resolvedTheme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenHelp: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  pendingCount: number;
  appVersion: string;
  /** v3.2：全局任务队列快照，驱动底部常驻迷你状态胶囊 */
  jobSnapshot: JobQueueSnapshot;
  onOpenTaskCenter: () => void;
}

const NAV_ITEMS: {
  key: NavKey;
  labelKey: 'tabConvert' | 'tabPdfToolbox' | 'navDocTools' | 'tabHistory' | 'navAutomation' | 'navSettings';
  Icon: React.FC<{ size?: number }>;
}[] = [
  { key: 'convert', labelKey: 'tabConvert', Icon: Convert },
  { key: 'pdf-toolbox', labelKey: 'tabPdfToolbox', Icon: Toolbox },
  { key: 'doc-tools', labelKey: 'navDocTools', Icon: DocTools },
  { key: 'history', labelKey: 'tabHistory', Icon: History },
  { key: 'automation', labelKey: 'navAutomation', Icon: Zap },
  { key: 'settings', labelKey: 'navSettings', Icon: Settings }
];

const Sidebar: React.FC<SidebarProps> = ({
  activeNav, onNavChange, themeMode, resolvedTheme, onToggleTheme, onOpenHelp,
  collapsed, onToggleCollapsed, pendingCount, appVersion, jobSnapshot, onOpenTaskCenter
}) => {
  const { t } = useTranslation();
  const collapseLabel = collapsed ? t('sidebarExpand') : t('sidebarCollapse');
  const { jobs, paused, counts } = jobSnapshot;
  const running = jobs.filter(job => job.status === 'running');
  const avgPercent = running.length > 0
    ? Math.round(running.reduce((sum, job) => sum + job.progress, 0) / running.length)
    : 0;
  const busy = counts.running > 0 || counts.pending > 0;
  const hasFailed = counts.failed > 0;
  const pillText = paused
    ? t('sidebarTaskPaused', { count: counts.pending })
    : counts.running > 0
      ? t('sidebarTaskRunning', { count: counts.running, percent: avgPercent })
      : counts.pending > 0
        ? `${t('taskCenterPending')} ${counts.pending}`
        : t('sidebarTaskCenter');

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className={`sidebar-brand ${collapsed ? 'centered' : ''}`}>
        {!collapsed && (
          <div className="sidebar-brand-text">
            <h1>{t('appTitle')}</h1>
            <p>File Convert Desk</p>
          </div>
        )}
        <button
          type="button"
          className="icon-btn sidebar-collapse-btn"
          onClick={onToggleCollapsed}
          title={collapseLabel}
          aria-label={collapseLabel}
          aria-expanded={!collapsed}
        >
          <PanelLeft />
        </button>
      </div>

      <nav className="sidebar-nav" aria-label={t('navSettings')}>
        {NAV_ITEMS.map(item => {
          const { Icon } = item;
          const isActive = activeNav === item.key;
          const label = t(item.labelKey);
          const badge = item.key === 'convert' && pendingCount > 0 ? pendingCount : undefined;
          return (
            <button
              key={item.key}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''} ${collapsed ? 'centered' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              title={collapsed ? label : undefined}
              aria-label={collapsed ? label : undefined}
              onClick={() => onNavChange(item.key)}
            >
              <span className="nav-icon" aria-hidden="true"><Icon /></span>
              {!collapsed && <span className="nav-label">{label}</span>}
              {badge !== undefined && (
                <span className="nav-badge" aria-label={`${badge}`}>{badge > 99 ? '99+' : badge}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className={`sidebar-task-pill ${collapsed ? 'centered' : ''} ${busy && !paused ? 'busy' : ''} ${paused ? 'paused' : ''}`}
          onClick={onOpenTaskCenter}
          title={collapsed ? pillText : undefined}
          aria-label={pillText}
        >
          <span className="sidebar-task-pill-icon" aria-hidden="true"><Convert size={15} /></span>
          {!collapsed && <span className="sidebar-task-pill-text">{pillText}</span>}
          {hasFailed && <span className="sidebar-task-fail-dot" title={t('sidebarTaskFailedDot')} />}
          {busy && !paused && (
            <span className="sidebar-task-pill-bar" aria-hidden="true">
              <span style={{ width: `${avgPercent}%` }} />
            </span>
          )}
        </button>
        <button
          type="button"
          className={`sidebar-theme-toggle ${collapsed ? 'centered' : ''}`}
          onClick={onToggleTheme}
          title={collapsed ? t('themeToggle') : undefined}
          aria-label={t('themeToggle')}
        >
          {resolvedTheme === 'dark' ? <Moon /> : <Sun />}
          {!collapsed && <span>{t('themeToggle')}</span>}
        </button>
        <button
          type="button"
          className={`nav-item sidebar-help-btn ${collapsed ? 'centered' : ''}`}
          onClick={onOpenHelp}
          title={collapsed ? t('helpShortcut') : undefined}
          aria-label={t('helpShortcut')}
        >
          <span className="nav-icon" aria-hidden="true"><Help /></span>
          {!collapsed && <span>{t('helpShortcut')}</span>}
        </button>
        {!collapsed && (
          <div className="sidebar-version" title={`v${appVersion}`}>
            v{appVersion} · {themeMode === 'system' ? 'Auto' : themeMode}
          </div>
        )}
      </div>
    </aside>
  );
};

export default Sidebar;
