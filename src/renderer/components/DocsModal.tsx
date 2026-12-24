import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { OFFLINE_DOC_SECTIONS, DocSection } from '../config/offline-docs';
import { Search, X } from './Icons';

interface DocsModalProps {
  onClose: () => void;
}

/** v3.0 阶段 4：内置离线使用手册（左侧目录 + 即时关键词搜索，100% 离线） */
const DocsModal: React.FC<DocsModalProps> = ({ onClose }) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement>(null);
  const handleClose = useCallback(() => onClose(), [onClose]);
  useModalA11y(dialogRef, handleClose);

  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string>(OFFLINE_DOC_SECTIONS[0].id);

  const filtered: DocSection[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return OFFLINE_DOC_SECTIONS;
    return OFFLINE_DOC_SECTIONS.filter(section => {
      const hay = [section.title, ...section.paragraphs, ...(section.bullets || []), section.code || '']
        .join('\n').toLowerCase();
      return hay.includes(q);
    });
  }, [query]);

  const active = filtered.find(s => s.id === activeId) || filtered[0];

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        className="modal docs-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('docsTitle')}
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-title">{t('docsTitle')}</div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('previewClose')}>
            <X />
          </button>
        </div>
        <div className="docs-search">
          <Search />
          <input
            className="input"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t('docsSearch')}
            aria-label={t('docsSearch')}
          />
        </div>
        <div className="docs-body">
          <nav className="docs-toc" aria-label={t('docsTitle')}>
            {filtered.length === 0 ? (
              <div className="docs-empty">{t('docsNoResult')}</div>
            ) : filtered.map(section => (
              <button
                key={section.id}
                type="button"
                className={`docs-toc-item ${active?.id === section.id ? 'active' : ''}`}
                onClick={() => setActiveId(section.id)}
              >{section.title}</button>
            ))}
          </nav>
          <div className="docs-content">
            {active && (
              <>
                <div className="docs-content-title">{active.title}</div>
                {active.paragraphs.map((p, i) => <p key={i} className="docs-paragraph">{p}</p>)}
                {active.bullets && (
                  <ul className="docs-bullets">
                    {active.bullets.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                )}
                {active.code && <pre className="docs-code"><code>{active.code}</code></pre>}
              </>
            )}
          </div>
        </div>
        <div className="docs-footer">{t('docsOfflineNote')}</div>
      </div>
    </div>
  );
};

export default DocsModal;
