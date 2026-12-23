import React from 'react';
import { HistoryEntry, Locale } from '../../types';
import { FORMAT_NAMES } from '../utils/file';
import { useTranslation } from '../../i18n/I18nProvider';
import { useDialogs } from './DialogProvider';

interface HistoryViewProps {
  entries: HistoryEntry[];
  locale: Locale;
  onOpenFile: (outputPath: string) => void;
  onOpenFolder: (outputPath: string) => void;
  onPreview: (filePath: string, fileName: string, comparePath?: string) => void;
  onRetransform: (entry: HistoryEntry) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

const HistoryView: React.FC<HistoryViewProps> = ({
  entries,
  locale,
  onOpenFile,
  onOpenFolder,
  onPreview,
  onRetransform,
  onRemove,
  onClear
}) => {
  const { t } = useTranslation();
  const { confirm } = useDialogs();
  const formatTime = (createdAt: string): string => {
    const date = new Date(createdAt);
    return Number.isNaN(date.getTime()) ? createdAt : date.toLocaleString(locale, { hour12: false });
  };

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '16px', gap: '12px' }}>
        <h3 style={{ flex: 1 }}>{t('tabHistory')}</h3>
        {entries.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => { void confirm(t('dialogConfirmClearHistory'), { title: t('confirmTitle') }).then(ok => { if (ok) onClear(); }); }}
          >
            {t('historyClear')}
          </button>
        )}
      </div>

      {entries.length === 0 && (
        <div style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--text-muted)' }}>
          <div style={{ fontSize: '40px', marginBottom: '12px' }}>🕘</div>
          {t('historyEmpty')}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {entries.map(entry => (
          <div
            key={entry.id}
            style={{
              border: '1px solid var(--border-default)', borderRadius: '8px', padding: '12px 14px',
              background: entry.status === 'success' ? 'var(--bg-surface)' : 'var(--color-warning-bg)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '14px' }}>{entry.status === 'success' ? '✅' : '❌'}</span>
              <span style={{ flex: 1, minWidth: 160, fontWeight: 500, wordBreak: 'break-all' }}>
                {entry.sourceName}
              </span>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                {FORMAT_NAMES[entry.sourceFormat]} → {FORMAT_NAMES[entry.targetFormat]}
              </span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{formatTime(entry.createdAt)}</span>
            </div>

            {entry.error && (
              <div style={{ fontSize: '12px', color: 'var(--color-error)', marginTop: '6px', wordBreak: 'break-all' }}>
                {entry.error}
              </div>
            )}
            {entry.outputPath && (
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px', wordBreak: 'break-all' }}>
                {t('saveLocation')}：{entry.outputPath}
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onPreview(entry.sourcePath, entry.sourceName)}>
                {t('previewOriginal')}
              </button>
              {entry.outputPath && (
                <>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onPreview(entry.outputPath!, entry.sourceName, entry.sourcePath)}>
                    {t('previewResult')}
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenFile(entry.outputPath!)}>
                    {t('openFile')}
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenFolder(entry.outputPath!)}>
                    {t('openFolder')}
                  </button>
                </>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onRetransform(entry)}>
                {t('historyRetransform')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRemove(entry.id)}>
                {t('presetDelete')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default HistoryView;
