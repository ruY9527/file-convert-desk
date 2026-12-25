import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileFormat, HistoryEntry, Locale } from '../../types';
import { FORMAT_NAMES } from '../utils/file';
import { formatExactTime, formatRelativeTime } from '../utils/time';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import SendToMenu from './SendToMenu';
import {
  Download, Eye, ExternalLink, Folder, History, Note, Refresh, Search, Star, Tag, Trash
} from './Icons';

interface HistoryViewProps {
  entries: HistoryEntry[];
  locale: Locale;
  onOpenFile: (outputPath: string) => void;
  onOpenFolder: (outputPath: string) => void;
  onPreview: (filePath: string, fileName: string, comparePath?: string) => void;
  onRetransform: (entry: HistoryEntry) => void;
  onRemove: (id: string) => void;
  onUpdateMeta: (id: string, patch: { starred?: boolean; tags?: string[]; note?: string }) => void;
  onExport: (format: 'csv' | 'json') => void;
}

type StatusFilter = 'all' | 'success' | 'error';

/** v2.8：内联备注/标签编辑弹窗（不使用 window.prompt） */
const HistoryNoteModal: React.FC<{
  entry: HistoryEntry;
  onSave: (tags: string[], note: string) => void;
  onClose: () => void;
}> = ({ entry, onSave, onClose }) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [tagsText, setTagsText] = useState((entry.tags || []).join(', '));
  const [note, setNote] = useState(entry.note || '');
  useModalA11y(ref, onClose);

  const submit = () => {
    const tags = tagsText
      .split(/[,，;；]/)
      .map(tag => tag.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    onSave(tags, note.slice(0, 2000));
  };

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" ref={ref} role="dialog" aria-modal="true" aria-label={t('historyEditMeta')} tabIndex={-1}>
        <div className="modal-title"><Note /> {t('historyEditMeta')}</div>
        <div className="modal-body doc-tools-pane" style={{ marginTop: '12px' }}>
          <div className="doc-tools-field">
            <label className="doc-tools-label" htmlFor="history-tags">{t('historyTags')}</label>
            <input
              id="history-tags"
              className="input"
              type="text"
              value={tagsText}
              placeholder={t('historyTagsPlaceholder')}
              onChange={e => setTagsText(e.target.value)}
            />
          </div>
          <div className="doc-tools-field">
            <label className="doc-tools-label" htmlFor="history-note">{t('historyNote')}</label>
            <textarea
              id="history-note"
              className="textarea"
              rows={4}
              value={note}
              placeholder={t('historyNotePlaceholder')}
              onChange={e => setNote(e.target.value)}
            />
          </div>
        </div>
        <div className="modal-actions" style={{ marginTop: '16px' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{t('cancel')}</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={submit}>{t('confirm')}</button>
        </div>
      </div>
    </div>
  );
};

const HistoryView: React.FC<HistoryViewProps> = ({
  entries,
  locale,
  onOpenFile,
  onOpenFolder,
  onPreview,
  onRetransform,
  onRemove,
  onUpdateMeta,
  onExport
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | FileFormat>('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [editing, setEditing] = useState<HistoryEntry | null>(null);

  const targetFormats = useMemo(
    () => Array.from(new Set(entries.map(entry => entry.targetFormat))),
    [entries]
  );

  const allTags = useMemo(
    () => Array.from(new Set(entries.flatMap(entry => entry.tags || []))).sort(),
    [entries]
  );

  useEffect(() => {
    if (tagFilter !== 'all' && !allTags.includes(tagFilter)) setTagFilter('all');
  }, [allTags, tagFilter]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return entries.filter(entry => {
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (formatFilter !== 'all' && entry.targetFormat !== formatFilter) return false;
      if (starredOnly && entry.starred !== true) return false;
      if (tagFilter !== 'all' && !(entry.tags || []).includes(tagFilter)) return false;
      if (!keyword) return true;
      return [entry.sourceName, entry.sourcePath, entry.outputPath, entry.note, ...(entry.tags || [])]
        .some(value => (value || '').toLowerCase().includes(keyword));
    });
  }, [entries, query, statusFilter, formatFilter, starredOnly, tagFilter]);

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
        <button
          type="button"
          className={`segment-btn history-starred-toggle ${starredOnly ? 'active' : ''}`}
          aria-pressed={starredOnly}
          onClick={() => setStarredOnly(v => !v)}
        ><Star filled={starredOnly} /> {t('historyStarredOnly')}</button>
        {allTags.length > 0 && (
          <select
            className="select select-sm history-format-select"
            aria-label={t('historyTags')}
            value={tagFilter}
            onChange={e => setTagFilter(e.target.value)}
          >
            <option value="all">{t('historyAllTags')}</option>
            {allTags.map(tag => <option key={tag} value={tag}>{tag}</option>)}
          </select>
        )}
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
        {entries.length > 0 && (
          <div className="history-export-group">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onExport('csv')}>
              <Download /> CSV
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onExport('json')}>
              <Download /> JSON
            </button>
          </div>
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
              <button
                type="button"
                className={`icon-btn history-star-btn ${entry.starred ? 'starred' : ''}`}
                title={entry.starred ? t('historyUnstar') : t('historyStar')}
                aria-label={entry.starred ? t('historyUnstar') : t('historyStar')}
                aria-pressed={entry.starred === true}
                onClick={() => onUpdateMeta(entry.id, { starred: entry.starred !== true })}
              ><Star filled={entry.starred === true} /></button>
              <span
                className={`status-dot ${entry.status === 'success' ? 'success' : 'error'}`}
                title={entry.status === 'success' ? t('statusSuccess') : t('statusError')}
              />
              <span className="history-name" title={entry.sourcePath}>{entry.sourceName}</span>
              <span className="history-route">
                {FORMAT_NAMES[entry.sourceFormat]} → {FORMAT_NAMES[entry.targetFormat]}
              </span>
              {(entry.tags || []).length > 0 && (
                <span className="history-tags">
                  {entry.tags!.map(tag => <span key={tag} className="history-tag"><Tag size={12} /> {tag}</span>)}
                </span>
              )}
              <span className="history-time" title={formatExactTime(entry.createdAt, locale)}>
                {formatRelativeTime(entry.createdAt, locale, t)}
              </span>
            </div>

            {entry.note && <div className="history-note">{entry.note}</div>}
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
                onClick={() => setEditing(entry)}
              ><Note /> {t('historyEditMeta')}</button>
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
                  <SendToMenu filePath={entry.outputPath} size="sm" />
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

      {editing && (
        <HistoryNoteModal
          entry={editing}
          onClose={() => setEditing(null)}
          onSave={(tags, note) => {
            onUpdateMeta(editing.id, { tags, note });
            setEditing(null);
          }}
        />
      )}
    </div>
  );
};

export default HistoryView;
