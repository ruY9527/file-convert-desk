import React from 'react';
import { useTranslation } from '../../i18n/I18nProvider';

export type NavKey = 'convert' | 'pdf-toolbox' | 'history' | 'automation' | 'settings';

interface SidebarProps {
  activeNav: NavKey;
  onNavChange: (nav: NavKey) => void;
  themeMode: 'system' | 'light' | 'dark';
  resolvedTheme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenHelp: () => void;
}

const NAV_ITEMS: { key: NavKey; labelKey: 'tabConvert' | 'tabPdfToolbox' | 'tabHistory' | 'navAutomation' | 'navSettings'; icon: string }[] = [
  { key: 'convert', labelKey: 'tabConvert', icon: '🔄' },
  { key: 'pdf-toolbox', labelKey: 'tabPdfToolbox', icon: '🧰' },
  { key: 'history', labelKey: 'tabHistory', icon: '🕘' },
  { key: 'automation', labelKey: 'navAutomation', icon: '⚡' },
  { key: 'settings', labelKey: 'navSettings', icon: '⚙️' }
];

const Sidebar: React.FC<SidebarProps> = ({
  activeNav, onNavChange, themeMode, resolvedTheme, onToggleTheme, onOpenHelp
}) => {
  const { t } = useTranslation();
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <h1>{t('appTitle')}</h1>
        <p>File Convert Desk</p>
      </div>

      <nav className="sidebar-nav" aria-label={t('navSettings')}>
        {NAV_ITEMS.map(item => (
          <button
            key={item.key}
            type="button"
            className={`nav-item ${activeNav === item.key ? 'active' : ''}`}
            aria-current={activeNav === item.key ? 'page' : undefined}
            onClick={() => onNavChange(item.key)}
          >
            <span className="nav-icon" aria-hidden="true">{item.icon}</span>
            <span>{t(item.labelKey)}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <button type="button" className="sidebar-theme-toggle" onClick={onToggleTheme} title={t('themeToggle')}>
          <span>{t('themeToggle')}</span>
          <span aria-hidden="true">{resolvedTheme === 'dark' ? '🌙' : '☀️'}</span>
        </button>
        <button type="button" className="nav-item" style={{ padding: '6px 10px', fontSize: '12px' }} onClick={onOpenHelp}>
          <span className="nav-icon" aria-hidden="true">❓</span>
          <span>{t('helpShortcut')}</span>
        </button>
        <div className="sidebar-version">v2.4.0 · {themeMode === 'system' ? 'Auto' : themeMode}</div>
      </div>
    </aside>
  );
};

export default Sidebar;
