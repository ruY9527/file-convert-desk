import React, { useEffect, useMemo, useRef, useState } from 'react';
import MarkdownIt from 'markdown-it';
import { PreviewContent } from '../../types';
import { isSafeUrl } from '../../converter/html-sanitize';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import ComparePreviewModal from './ComparePreviewModal';

interface PreviewModalProps {
  filePath: string;
  fileName: string;
  /** 转换前源文件路径；提供后可切换左右分屏前后对比 */
  comparePath?: string;
  onClose: () => void;
}

const markdownIt = new MarkdownIt({ html: false, linkify: true, typographer: true });
markdownIt.validateLink = isSafeUrl;

const PreviewModal: React.FC<PreviewModalProps> = ({ filePath, fileName, comparePath, onClose }) => {
  const { t } = useTranslation();
  const [content, setContent] = useState<PreviewContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [compareMode, setCompareMode] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y(dialogRef, onClose);

  useEffect(() => {
    let mounted = true;
    if (!window.electronAPI) {
      setError(t('errBrowserPreview'));
      return;
    }
    window.electronAPI.readPreviewContent(filePath)
      .then(result => { if (mounted) setContent(result); })
      .catch((err: unknown) => {
        if (mounted) setError(err instanceof Error ? err.message : t('previewLoading'));
      });
    return () => { mounted = false; };
  }, [filePath]);

  const pages = useMemo(() => {
    if (!content || content.kind !== 'pdf-pages') return [];
    try {
      return JSON.parse(content.content) as string[];
    } catch {
      return [];
    }
  }, [content]);

  const renderedMarkdown = useMemo(() => {
    if (!content || content.kind !== 'markdown') return '';
    return markdownIt.render(content.content);
  }, [content]);

  if (compareMode && comparePath) {
    return <ComparePreviewModal beforePath={comparePath} afterPath={filePath} onClose={onClose} />;
  }

  return (
    <div
      role="presentation"
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('previewTitle', { name: fileName })}
        tabIndex={-1}
        className="card"
        style={{ width: '860px', maxWidth: '94vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column', margin: 0 }}
        onClick={(event) => event.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px', gap: '12px' }}>
          <h3 style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('previewTitle', { name: fileName })}
          </h3>
          {content?.kind === 'markdown' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowSource(prev => !prev)}
            >
              {showSource ? t('previewRendered') : t('previewSource')}
            </button>
          )}
          {comparePath && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setCompareMode(true)}
            >
              {t('compareMode')}
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{t('previewClose')}</button>
        </div>

        {content?.notice && (
          <div style={{
            background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning-border)', borderRadius: '6px',
            padding: '8px 12px', fontSize: '13px', color: 'var(--color-warning)', marginBottom: '12px'
          }}>
            {content.notice}
          </div>
        )}

        <div aria-live="polite" style={{ flex: 1, overflow: 'auto', border: '1px solid var(--border-default)', borderRadius: '6px', background: 'var(--bg-surface)' }}>
          {error && (
            <div style={{ padding: '24px', color: 'var(--color-error)', textAlign: 'center' }}>{error}</div>
          )}

          {!error && !content && <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('previewLoading')}</div>}

          {content?.kind === 'text' && (
            <pre style={{ margin: 0, padding: '16px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '13px' }}>
              {content.content}
            </pre>
          )}

          {content?.kind === 'markdown' && (
            showSource
              ? <pre style={{ margin: 0, padding: '16px', whiteSpace: 'pre-wrap', fontSize: '13px' }}>{content.content}</pre>
              : <div className="markdown-body" style={{ padding: '16px', lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: renderedMarkdown }} />
          )}

          {content?.kind === 'html' && (
            <iframe
              title="HTML 预览"
              srcDoc={content.content}
              sandbox=""
              style={{ width: '100%', minHeight: '520px', border: 0, display: 'block' }}
            />
          )}

          {content?.kind === 'pdf-pages' && pages.length > 0 && (
            <div style={{ textAlign: 'center', padding: '16px' }}>
              <img
                src={`data:image/png;base64,${pages[pageIndex]}`}
                alt={`第 ${pageIndex + 1} 页`}
                style={{ maxWidth: '100%', boxShadow: '0 2px 8px rgba(0,0,0,0.15)' }}
              />
              <div style={{ marginTop: '12px', display: 'flex', gap: '12px', justifyContent: 'center', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={pageIndex === 0}
                  onClick={() => setPageIndex(prev => Math.max(0, prev - 1))}
                >{t('previewPrev')}</button>
                <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  {pageIndex + 1} / {pages.length}
                  {content.pageCount && content.pageCount > pages.length ? ` (${content.pageCount})` : ''}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={pageIndex >= pages.length - 1}
                  onClick={() => setPageIndex(prev => Math.min(pages.length - 1, prev + 1))}
                >{t('previewNext')}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PreviewModal;
