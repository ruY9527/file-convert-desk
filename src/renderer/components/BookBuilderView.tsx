import React, { useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { BookChapterInput } from '../../converter/book-builder';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

function baseTitle(filePath: string): string {
  const name = filePath.split(/[\\/]/).pop() || filePath;
  return name.replace(/\.[^.]+$/, '');
}

/** v3.8 阶段 2：多文档合集 → 电子书生成器（EPUB 3 / 带书签精装 PDF） */
const BookBuilderView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [chapters, setChapters] = useState<BookChapterInput[]>(() =>
    (externalPaths || [])
      .filter(p => /\.(md|markdown|docx|html?|txt)$/i.test(p))
      .map(filePath => ({ filePath, title: baseTitle(filePath) }))
  );
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [publisher, setPublisher] = useState('');
  const [description, setDescription] = useState('');
  const [coverPath, setCoverPath] = useState('');
  const [format, setFormat] = useState<'epub' | 'pdf'>('epub');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const addChapters = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const valid = (picked || []).filter(p => /\.(md|markdown|docx|html?|txt)$/i.test(p));
    if (valid.length === 0) return;
    valid.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    setChapters(prev => {
      const existing = new Set(prev.map(c => c.filePath));
      const added = valid.filter(p => !existing.has(p)).map(filePath => ({ filePath, title: baseTitle(filePath) }));
      return [...prev, ...added];
    });
  };

  const move = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= chapters.length) return;
    const next = [...chapters];
    [next[idx], next[target]] = [next[target], next[idx]];
    setChapters(next);
  };

  const handleBuild = async () => {
    if (!window.electronAPI || chapters.length === 0 || !title.trim()) return;
    const out = await window.electronAPI.selectSavePath(`${title.trim()}.${format}`, [format]);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.bookBuild({
        chapters,
        metadata: {
          title: title.trim(),
          author: author.trim() || undefined,
          publisher: publisher.trim() || undefined,
          description: description.trim() || undefined,
          coverImagePath: coverPath || undefined
        },
        format,
        outputPath: out
      });
      setOutputs([res.outputPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('bookBuilderIntro')}</p>
        <div className="doc-tools-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void addChapters()}>
            {t('bookBuilderAddChapters')}
          </button>
          {chapters.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChapters([])}>
              {t('toolClear')}
            </button>
          )}
        </div>
      </div>

      {chapters.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 240, overflowY: 'auto', marginBottom: 12 }}>
          {chapters.map((ch, idx) => (
            <div key={ch.filePath} className="doc-tools-row" style={{ gap: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', width: 24 }}>{idx + 1}.</span>
              <input
                className="input input-sm"
                style={{ flex: 1 }}
                value={ch.title || ''}
                onChange={e => setChapters(prev => prev.map((item, i) => i === idx ? { ...item, title: e.target.value } : item))}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => move(idx, -1)}>↑</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => move(idx, 1)}>↓</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChapters(prev => prev.filter((_, i) => i !== idx))}>×</button>
            </div>
          ))}
        </div>
      )}

      <div className="doc-tools-row">
        <label style={{ flex: 1 }}>
          {t('bookBuilderBookTitle')}
          <input className="input" value={title} onChange={e => setTitle(e.target.value)} />
        </label>
        <label style={{ flex: 1 }}>
          {t('bookBuilderAuthor')}
          <input className="input" value={author} onChange={e => setAuthor(e.target.value)} />
        </label>
        <label>
          {t('mailMergeTarget')}
          <select className="select" value={format} onChange={e => setFormat(e.target.value as 'epub' | 'pdf')}>
            <option value="epub">EPUB 3</option>
            <option value="pdf">PDF</option>
          </select>
        </label>
      </div>

      <div className="doc-tools-row" style={{ marginTop: 8 }}>
        <label style={{ flex: 1 }}>
          {t('bookBuilderPublisher')}
          <input className="input" value={publisher} onChange={e => setPublisher(e.target.value)} />
        </label>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          style={{ alignSelf: 'flex-end' }}
          onClick={async () => {
            const picked = await window.electronAPI?.selectFiles();
            const img = picked?.find(p => /\.(png|jpe?g|webp)$/i.test(p));
            if (img) setCoverPath(img);
          }}
        >
          {coverPath ? t('bookBuilderCoverSelected') : t('bookBuilderPickCover')}
        </button>
      </div>

      <label style={{ display: 'block', marginTop: 8 }}>
        {t('bookBuilderDescription')}
        <textarea className="textarea" rows={2} value={description} onChange={e => setDescription(e.target.value)} />
      </label>

      <div className="doc-tools-row" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-primary" disabled={busy || chapters.length === 0 || !title.trim()} onClick={() => void handleBuild()}>
          {t('bookBuilderRun')}
        </button>
      </div>

      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default BookBuilderView;
