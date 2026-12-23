import React, { useEffect, useMemo, useRef, useState } from 'react';
import MarkdownIt from 'markdown-it';
import { PreviewContent } from '../../types';
import { isSafeUrl, sanitizeHtml } from '../../converter/html-sanitize';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { useToast } from './ToastProvider';
import { useDialogs } from './DialogProvider';
import ComparePreviewModal from './ComparePreviewModal';

interface PreviewModalProps {
  filePath: string;
  fileName: string;
  /** 转换前源文件路径；提供后可切换左右分屏前后对比 */
  comparePath?: string;
  /** v2.7 OCR 低置信度行号（1-based），进入编辑态后高亮并提供「下一处待校对」 */
  proofreadLowConfidenceLines?: number[];
  onClose: () => void;
}

const markdownIt = new MarkdownIt({ html: false, linkify: true, typographer: true });
markdownIt.validateLink = isSafeUrl;

type FormatAction = 'h1' | 'h2' | 'h3' | 'bold' | 'italic' | 'list' | 'code' | 'table' | 'html-h1' | 'html-bold' | 'html-italic' | 'html-list' | 'html-code' | 'html-table';

function formatSnippet(action: FormatAction, selected: string): { text: string; cursorOffset: number } {
  const body = selected || '文本';
  switch (action) {
    case 'h1': return { text: `# ${body}`, cursorOffset: 2 };
    case 'h2': return { text: `## ${body}`, cursorOffset: 3 };
    case 'h3': return { text: `### ${body}`, cursorOffset: 4 };
    case 'bold': return { text: `**${body}**`, cursorOffset: 2 };
    case 'italic': return { text: `*${body}*`, cursorOffset: 1 };
    case 'list': return { text: `- ${body}`, cursorOffset: 2 };
    case 'code': return { text: `\`\`\`\n${body}\n\`\`\``, cursorOffset: 4 };
    case 'table': return { text: '| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |', cursorOffset: 2 };
    case 'html-h1': return { text: `<h1>${body}</h1>`, cursorOffset: 4 };
    case 'html-bold': return { text: `<strong>${body}</strong>`, cursorOffset: 9 };
    case 'html-italic': return { text: `<em>${body}</em>`, cursorOffset: 4 };
    case 'html-list': return { text: `<ul>\n  <li>${body}</li>\n</ul>`, cursorOffset: 10 };
    case 'html-code': return { text: `<pre><code>${body}</code></pre>`, cursorOffset: 11 };
    case 'html-table': return { text: '<table>\n  <tr><th>列 1</th><th>列 2</th></tr>\n  <tr><td>内容</td><td>内容</td></tr>\n</table>', cursorOffset: 8 };
  }
}

const PreviewModal: React.FC<PreviewModalProps> = ({ filePath, fileName, comparePath, proofreadLowConfidenceLines, onClose }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { confirm } = useDialogs();
  const [content, setContent] = useState<PreviewContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [compareMode, setCompareMode] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState('');
  const [savedDraft, setSavedDraft] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [proofreadIndex, setProofreadIndex] = useState(0);
  const lowLines = useMemo(() => (proofreadLowConfidenceLines || []).filter(n => n > 0), [proofreadLowConfidenceLines]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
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

  const renderedDraftMarkdown = useMemo(() => {
    if (content?.kind !== 'markdown') return '';
    return markdownIt.render(draft);
  }, [content?.kind, draft]);

  const canEdit = !!content && ['markdown', 'text', 'html'].includes(content.kind) && !!window.electronAPI;
  const dirty = draft !== savedDraft;
  const isHtml = content?.kind === 'html';

  /** 用多条线性渐变在编辑区逐行高亮 OCR 低置信度行，随文本框内容一起滚动 */
  const proofreadHighlightStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (lowLines.length === 0) return undefined;
    const lineHeight = 20.8; // 13px * 1.6
    const unique = Array.from(new Set(lowLines)).sort((a, b) => a - b);
    return {
      backgroundImage: unique.map(() => 'linear-gradient(to bottom, var(--ocr-low-bg) 0px, var(--ocr-low-bg) 20.8px, transparent 20.8px)').join(', '),
      backgroundPosition: unique.map(n => `0 ${(n - 1) * lineHeight}px`).join(', '),
      backgroundRepeat: 'no-repeat',
      backgroundAttachment: 'local'
    };
  }, [lowLines]);

  const enterEdit = async () => {
    if (!window.electronAPI) return;
    setEditLoading(true);
    try {
      const res = await window.electronAPI.editRead(filePath);
      setDraft(res.content);
      setSavedDraft(res.content);
      setEditMode(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setEditLoading(false);
    }
  };

  const exitEdit = async () => {
    if (dirty) {
      const ok = await confirm(`${t('editUnsavedHint')}。${t('confirm')}退出并丢弃修改？`);
      if (!ok) return;
    }
    setEditMode(false);
  };

  /** 定位到下一处低置信度行并选中该行，供人工校对 */
  const jumpToNextLowConfidenceLine = () => {
    const area = textareaRef.current;
    if (!area || lowLines.length === 0) return;
    const lineNo = lowLines[proofreadIndex % lowLines.length];
    setProofreadIndex(prev => (prev + 1) % lowLines.length);
    const text = area.value;
    const lineStarts = [0];
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] === '\n') lineStarts.push(i + 1);
    }
    const start = lineStarts[lineNo - 1] ?? 0;
    const lineEnd = lineStarts[lineNo] !== undefined ? lineStarts[lineNo] - 1 : text.length;
    area.focus();
    area.setSelectionRange(start, Math.max(start, lineEnd));
    const lineHeight = parseFloat(getComputedStyle(area).lineHeight) || 20;
    area.scrollTop = Math.max(0, (lineNo - 4) * lineHeight);
  };

  /** 在光标处插入或包裹格式片段，并恢复选区 */
  const applyFormat = (action: FormatAction) => {
    const area = textareaRef.current;
    if (!area) return;
    const start = area.selectionStart;
    const end = area.selectionEnd;
    const snippet = formatSnippet(action, draft.slice(start, end));
    const next = draft.slice(0, start) + snippet.text + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      area.focus();
      const cursor = Math.min(start + snippet.cursorOffset, next.length);
      area.setSelectionRange(cursor, cursor);
    });
  };

  const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      const area = event.currentTarget;
      const start = area.selectionStart;
      const end = area.selectionEnd;
      setDraft(draft.slice(0, start) + '  ' + draft.slice(end));
      requestAnimationFrame(() => area.setSelectionRange(start + 2, start + 2));
    }
  };

  const handleSaveSource = async () => {
    if (!window.electronAPI || content?.truncated) return;
    setBusy(true);
    try {
      await window.electronAPI.editSave(filePath, draft);
      setSavedDraft(draft);
      toast(t('editSaved', { path: fileName }), 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAs = async () => {
    if (!window.electronAPI) return;
    const ext = fileName.includes('.') ? (fileName.split('.').pop() || 'txt') : 'txt';
    const base = fileName.replace(/\.[^.]+$/, '');
    const target = await window.electronAPI.selectSavePath(`${base}-edited.${ext}`, [ext]);
    if (!target) return;
    setBusy(true);
    try {
      await window.electronAPI.editSave(target, draft);
      setSavedDraft(draft);
      toast(t('editSaved', { path: target }), 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReExport = async (targetFormat: 'pdf' | 'docx' | 'html') => {
    if (!window.electronAPI) return;
    const base = fileName.replace(/\.[^.]+$/, '');
    const target = await window.electronAPI.selectSavePath(`${base}-edited.${targetFormat}`, [targetFormat]);
    if (!target) return;
    setBusy(true);
    try {
      const res = await window.electronAPI.editExport(filePath, draft, targetFormat, target);
      if (res.success && res.outputPath) toast(t('editExportDone', { path: res.outputPath }), 'success');
      else toast(res.error || t('errGeneric'), 'error');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const formatButtons: { action: FormatAction; label: string }[] = isHtml
    ? [
        { action: 'html-h1', label: 'H1' }, { action: 'html-bold', label: 'B' }, { action: 'html-italic', label: 'I' },
        { action: 'html-list', label: 'UL' }, { action: 'html-code', label: 'PRE' }, { action: 'html-table', label: 'Table' }
      ]
    : [
        { action: 'h1', label: 'H1' }, { action: 'h2', label: 'H2' }, { action: 'h3', label: 'H3' },
        { action: 'bold', label: 'B' }, { action: 'italic', label: 'I' }, { action: 'list', label: 'List' },
        { action: 'code', label: 'Code' }, { action: 'table', label: 'Table' }
      ];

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
        style={{
          width: editMode ? '1180px' : '860px', maxWidth: '96vw', maxHeight: '90vh',
          display: 'flex', flexDirection: 'column', margin: 0
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
          <h3 style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('previewTitle', { name: fileName })}
          </h3>
          {editMode ? (
            <button type="button" className="btn btn-secondary btn-sm" disabled={editLoading} onClick={() => void exitEdit()}>
              {t('previewView')}
            </button>
          ) : (
            <>
              {content?.kind === 'markdown' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowSource(prev => !prev)}
                >
                  {showSource ? t('previewRendered') : t('previewSource')}
                </button>
              )}
              {canEdit && (
                <button type="button" className="btn btn-primary btn-sm" disabled={editLoading} onClick={() => void enterEdit()}>
                  {t('previewEdit')}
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
            </>
          )}
        </div>

        {content?.notice && (
          <div style={{
            background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning-border)', borderRadius: '6px',
            padding: '8px 12px', fontSize: '13px', color: 'var(--color-warning)', marginBottom: '12px'
          }}>
            {content.notice}
          </div>
        )}

        {editMode ? (
          <>
            <div className="editor-toolbar" role="toolbar" aria-label={t('previewEdit')}>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginRight: '4px' }}>{t('editEditor')}</span>
              {formatButtons.map(btn => (
                <button key={btn.action} type="button" className="segment-btn" onClick={() => applyFormat(btn.action)}>
                  {btn.label}
                </button>
              ))}
              {dirty && <span style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--color-warning)' }}>{t('editUnsavedHint')}</span>}
            </div>
            {lowLines.length > 0 && (
              <div className="ocr-proofread-banner">
                <span>{t('ocrProofreadHint', { count: lowLines.length })}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={jumpToNextLowConfidenceLine}>
                  {t('ocrNextLowConf')}
                </button>
              </div>
            )}
            <div className="editor-split">
              <textarea
                ref={textareaRef}
                className="textarea editor-textarea"
                aria-label={t('editEditor')}
                value={draft}
                style={proofreadHighlightStyle}
                spellCheck={false}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={handleEditorKeyDown}
              />
              <div className="editor-preview" aria-live="polite">
                {content?.kind === 'markdown' && (
                  <div className="markdown-body" style={{ padding: '16px', lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: renderedDraftMarkdown }} />
                )}
                {content?.kind === 'text' && (
                  <pre style={{ margin: 0, padding: '16px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '13px' }}>{draft}</pre>
                )}
                {content?.kind === 'html' && (
                  <iframe title={t('editLivePreview')} srcDoc={sanitizeHtml(draft)} sandbox="" style={{ width: '100%', height: '100%', border: 0, display: 'block' }} />
                )}
              </div>
            </div>
            <div className="editor-actions">
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !dirty || !!content?.truncated} onClick={() => void handleSaveSource()}>
                {t('editSaveSource')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void handleSaveAs()}>
                {t('editSaveAs')}
              </button>
              <span style={{ flex: 1 }} />
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('editExportAs')}：</span>
              {(['pdf', 'docx', 'html'] as const).map(fmt => (
                <button key={fmt} type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void handleReExport(fmt)}>
                  {fmt.toUpperCase()}
                </button>
              ))}
            </div>
          </>
        ) : (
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
        )}
      </div>
    </div>
  );
};

export default PreviewModal;
