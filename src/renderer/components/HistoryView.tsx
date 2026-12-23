import React, { useMemo, useState } from 'react';
import { FileFormat, HistoryEntry, Locale } from '../../types';
import { FORMAT_NAMES } from '../utils/file';
import { formatExactTime, formatRelativeTime } from '../utils/time';
import { useTranslation } from '../../i18n/I18nProvider';
import { Eye, ExternalLink, Folder, History, Refresh, Search, Trash } from './Icons';

interface HistoryViewProps {
  entries: HistoryEntry[];
  locale: Locale;
  onOpenFile: (outputPath: string) => void;
  onOpenFolder: (outputPath: string) => void;
  onPreview: (filePath: string, fileName: string, comparePath?: string) => void;
  onRetransform: (entry: HistoryEntry) => void;
  onRemove: (id: string) => void;
}

type StatusFilter = 'all' | 'success' | 'error';

const HistoryView: React.FC<HistoryViewProps> = ({
  entries,
  locale,
  onOpenFile,
  onOpenFolder,
  onPreview,
  onRetransform,
  onRemove
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | FileFormat>('all');

  const targetFormats = useMemo(
    () => Array.from(new Set(entries.map(entry => entry.targetFormat))),
    [entries]
  );

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return entries.filter(entry => {
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (formatFilter !== 'all' && entry.targetFormat !== formatFilter) return false;
      if (!keyword) return true;
      return [entry.sourceName, entry.sourcePath, entry.outputPath]
        .some(value => (value || '').toLowerCase().includes(keyword));
    });
  }, [entries, query, statusFilter, formatFilter]);

  const statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: t('historyFilterAll') },
    { value: 'success', label: t('statusSuccess') },
    { value: 'error', label: t('statusError') }
  ];

  return (
    <div className="history-view">
      <div className="history-filter-bar">
        <div className="history-search">
          <Search size={15} />
          <input
            className="input input-sm"
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t('historySearch')}
            aria-label={t('historySearch')}
          />
        </div>
        <div className="segmented-control" role="group" aria-label={t('tabHistory')}>
          {statusOptions.map(option => (
            <button
              key={option.value}
              type="button"
              className={`segment-btn ${statusFilter === option.value ? 'active' : ''}`}
              aria-pressed={statusFilter === option.value}
              onClick={() => setStatusFilter(option.value)}
            >{option.label}</button>
          ))}
        </div>
        {targetFormats.length > 1 && (
          <select
            className="select select-sm history-format-select"
            aria-label={t('convertTo')}
            value={formatFilter}
            onChange={e => setFormatFilter(e.target.value as 'all' | FileFormat)}
          >
            <option value="all">{t('historyFilterAll')}</option>
            {targetFormats.map(format => (
              <option key={format} value={format}>{FORMAT_NAMES[format]}</option>
            ))}
          </select>
        )}
        {entries.length > 0 && (
          <span className="history-count">{t('historyCount', { count: filtered.length })}</span>
        )}
      </div>

      {entries.length === 0 && (
        <div className="history-empty">
          <History size={32} />
          <div>{t('historyEmpty')}</div>
        </div>
      )}
      {entries.length > 0 && filtered.length === 0 && (
        <div className="history-empty">
          <Search size={32} />
          <div>{t('historyNoMatch')}</div>
        </div>
      )}

      <div className="history-list">
        {filtered.map(entry => (
          <div key={entry.id} className={`history-item ${entry.status === 'error' ? 'failed' : ''}`}>
            <div className="history-item-main">
              <span
                className={`status-dot ${entry.status === 'success' ? 'success' : 'error'}`}
                title={entry.status === 'success' ? t('statusSuccess') : t('statusError')}
              />
              <span className="history-name" title={entry.sourcePath}>{entry.sourceName}</span>
              <span className="history-route">
                {FORMAT_NAMES[entry.sourceFormat]} → {FORMAT_NAMES[entry.targetFormat]}
              </span>
              <span className="history-time" title={formatExactTime(entry.createdAt, locale)}>
                {formatRelativeTime(entry.createdAt, locale, t)}
              </span>
            </div>

            {entry.error && <div className="history-error">{entry.error}</div>}
            {entry.outputPath && (
              <div className="history-path" title={entry.outputPath}>
                {t('saveLocation')}：{entry.outputPath}
              </div>
            )}

            <div className="history-item-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onPreview(entry.sourcePath, entry.sourceName)}
              ><Eye /> {t('previewOriginal')}</button>
              {entry.outputPath && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onPreview(entry.outputPath!, entry.sourceName, entry.sourcePath)}
                  ><Eye /> {t('previewResult')}</button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onOpenFile(entry.outputPath!)}
                  ><ExternalLink /> {t('openFile')}</button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onOpenFolder(entry.outputPath!)}
                  ><Folder /> {t('openFolder')}</button>
                </>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onRetransform(entry)}
              ><Refresh /> {t('historyRetransform')}</button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onRemove(entry.id)}
              ><Trash /> {t('presetDelete')}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default HistoryView;
