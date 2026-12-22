import React, { useEffect, useMemo, useRef, useState } from 'react';
import MarkdownIt from 'markdown-it';
import { PreviewContent } from '../../types';
import { isSafeUrl } from '../../converter/html-sanitize';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';

interface ComparePreviewModalProps {
  beforePath: string;
  afterPath: string;
  onClose: () => void;
}

const markdownIt = new MarkdownIt({ html: false, linkify: true, typographer: true });
markdownIt.validateLink = isSafeUrl;

function PreviewPane({ filePath, title }: { filePath: string; title: string }) {
  const [content, setContent] = useState<PreviewContent | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    if (!window.electronAPI) {
      setError('Preview unavailable');
      return;
    }
    window.electronAPI.readPreviewContent(filePath)
      .then(result => { if (mounted) setContent(result); })
      .catch((err: unknown) => { if (mounted) setError(err instanceof Error ? err.message : 'Error'); });
    return () => { mounted = false; };
  }, [filePath]);

  const renderedMarkdown = useMemo(() =>
    content?.kind === 'markdown' ? markdownIt.render(content.content) : '', [content]);

  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '8px', paddingLeft: '4px' }}>{title}</div>
      <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--border-default)', borderRadius: '6px', background: 'var(--bg-surface)' }}>
        {error && <div style={{ padding: '16px', color: 'var(--color-error)' }}>{error}</div>}
        {!error && !content && <div style={{ padding: '16px', color: 'var(--text-muted)' }}>…</div>}
        {content?.kind === 'table' && (
          <pre style={{ margin: 0, padding: '12px', whiteSpace: 'pre-wrap', fontSize: '12px' }}>{content.content}</pre>
        )}
        {content?.kind === 'text' && (
          <pre style={{ margin: 0, padding: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '12px' }}>{content.content}</pre>
        )}
        {content?.kind === 'markdown' && (
          <div className="markdown-body" style={{ padding: '12px', lineHeight: 1.6 }} dangerouslySetInnerHTML={{ __html: renderedMarkdown }} />
        )}
        {content?.kind === 'html' && (
          <iframe title={title} srcDoc={content.content} sandbox="" style={{ width: '100%', minHeight: '400px', border: 0 }} />
        )}
        {content?.kind === 'pdf-pages' && (() => {
          try {
            const pages = JSON.parse(content.content) as string[];
            return pages[0] ? <img src={`data:image/png;base64,${pages[0]}`} alt={title} style={{ maxWidth: '100%' }} /> : null;
          } catch { return null; }
        })()}
      </div>
    </div>
  );
}

/** 左右分屏对比预览，拖拽中间分隔条调整比例（纯 CSS flex，零外部依赖） */
const ComparePreviewModal: React.FC<ComparePreviewModalProps> = ({ beforePath, afterPath, onClose }) => {
  const { t } = useTranslation();
  const [ratio, setRatio] = useState(50);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y(dialogRef, onClose);

  const onMouseMove = (event: React.MouseEvent) => {
    if (!draggingRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const percent = ((event.clientX - rect.left) / rect.width) * 100;
    setRatio(Math.max(15, Math.min(85, percent)));
  };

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
        aria-label={t('compareMode')}
        tabIndex={-1}
        className="card"
        style={{ width: '96vw', maxWidth: '1400px', height: '86vh', display: 'flex', flexDirection: 'column', margin: 0 }}
        onClick={event => event.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ flex: 1 }}>{t('compareMode')}</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{t('previewClose')}</button>
        </div>
        <div
          ref={containerRef}
          style={{ flex: 1, display: 'flex', gap: '8px', minHeight: 0 }}
          onMouseMove={onMouseMove}
          onMouseUp={() => { draggingRef.current = false; }}
          onMouseLeave={() => { draggingRef.current = false; }}
        >
          <div style={{ width: `${ratio}%`, display: 'flex' }}>
            <PreviewPane filePath={beforePath} title={t('compareBefore')} />
          </div>
          <div
            role="separator"
            onMouseDown={() => { draggingRef.current = true; }}
            style={{ width: '6px', cursor: 'col-resize', background: 'var(--border-default)', borderRadius: '3px', flexShrink: 0 }}
          />
          <div style={{ flex: 1, display: 'flex' }}>
            <PreviewPane filePath={afterPath} title={t('compareAfter')} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default ComparePreviewModal;
