import React, { useEffect, useState } from 'react';
import { ConversionPreset, HistoryEntry } from '../../types';
import { LocalStats } from '../../main/local-stats';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { Zap } from './Icons';

interface HomeQuickPanelProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** 点击常用预设：带该预设唤起文件选择 */
  onPresetPick: (preset: ConversionPreset) => void;
  /** 点击最近记录：打开输出文件 */
  onHistoryOpen: (entry: HistoryEntry) => void;
  /** 历史条目数变化时刷新本地统计 */
  refreshKey: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** 首页快捷工作台：仅读本地 history.json / presets.json，零网络请求、零遥测 */
const HomeQuickPanel: React.FC<HomeQuickPanelProps> = ({
  collapsed, onToggleCollapsed, onPresetPick, onHistoryOpen, refreshKey
}) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [stats, setStats] = useState<LocalStats | null>(null);

  useEffect(() => {
    let mounted = true;
    if (!window.electronAPI || collapsed) return;
    window.electronAPI.getLocalStats()
      .then(res => { if (mounted) setStats(res); })
      .catch(() => { if (mounted) setStats(null); });
    return () => { mounted = false; };
  }, [collapsed, refreshKey]);

  const presets = (stats?.presets || []).slice(0, 4);
  const recent = stats?.recent || [];

  return (
    <div className="quick-panel" style={{ marginTop: '16px' }}>
      <button type="button" className="quick-panel-header" onClick={onToggleCollapsed} aria-expanded={!collapsed}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Zap /> {t('quickPanelTitle')}</span>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{collapsed ? '▸' : '▾'}</span>
      </button>

      {!collapsed && (
        <div className="quick-panel-body">
          <div className="quick-section">
            <div className="quick-section-title">{t('quickPresets')}</div>
            {presets.length === 0 ? (
              <div className="quick-muted">{t('quickNoPresets')}</div>
            ) : (
              <div className="quick-preset-grid">
                {presets.map(preset => (
                  <button key={preset.id} type="button" className="quick-card" onClick={() => onPresetPick(preset)}>
                    <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {preset.name}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-primary)' }}>
                      → {preset.targetFormat.toUpperCase()}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="quick-section">
            <div className="quick-section-title">{t('quickRecent')}</div>
            {recent.length === 0 ? (
              <div className="quick-muted">{t('quickNoData')}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {recent.map(entry => (
                  <div key={entry.id} className="quick-recent-row">
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={entry.sourceName}>
                      {entry.sourceName}
                      <span style={{ color: 'var(--text-muted)', marginLeft: '6px', fontSize: '11px' }}>
                        {entry.sourceFormat.toUpperCase()} → {entry.targetFormat.toUpperCase()}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={entry.status !== 'success' || !entry.outputPath}
                      onClick={() => {
                        if (entry.outputPath) {
                          onHistoryOpen(entry);
                        } else {
                          toast(t('quickNoData'), 'warning');
                        }
                      }}
                    >{t('quickOpenResult')}</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="quick-section">
            <div className="quick-section-title">{t('quickStats')}</div>
            <div className="quick-stats-row">
              <div className="quick-stat"><strong>{stats?.totalSuccess ?? 0}</strong><span>{t('quickTotal')}</span></div>
              <div className="quick-stat"><strong>{stats?.topRoute ?? '—'}</strong><span>{t('quickTopRoute')}</span></div>
              <div className="quick-stat"><strong>{formatBytes(stats?.pdfSavedBytes ?? 0)}</strong><span>{t('quickPdfSaved')}</span></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HomeQuickPanel;
