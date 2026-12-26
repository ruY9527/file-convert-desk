import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type { PdfTocEntry } from '../../../converter/pdf-cover-toc';
import ToolOutputBanner from './ToolOutputBanner';

/** v5.0：PDF 封面页与可点击目录页生成面板 */
const CoverTocPanel: React.FC<{ initialPath?: string }> = ({ initialPath }) => {
  const { t } = useTranslation();
  const [inputPath, setInputPath] = useState(initialPath || '');
  useEffect(() => {
    if (initialPath) setInputPath(initialPath);
  }, [initialPath]);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState('');
  const [tocText, setTocText] = useState('Chapter 1 Overview | 1\nChapter 2 Details | 2');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pickPdf = async () => {
    const picked = await window.electronAPI?.selectFiles();
    if (picked?.[0]) setInputPath(picked[0]);
  };

  const handleGenerate = async () => {
    if (!inputPath || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath('with-cover-toc.pdf', ['pdf']);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const entries: PdfTocEntry[] = tocText
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
          const [rawTitle, rawPage] = line.split('|').map(s => s.trim());
          return { title: rawTitle || '', page: Math.max(1, Number(rawPage) || 1), level: 1 as const };
        })
        .filter(e => e.title);
      const res = await window.electronAPI.pdfCoverToc({
        inputPath,
        outputPath: out,
        cover: title.trim() ? { title: title.trim(), subtitle: subtitle.trim() || undefined, author: author.trim() || undefined, date: new Date().toISOString().slice(0, 10) } : undefined,
        toc: entries.length > 0 ? { heading: 'Table of Contents', entries } : undefined
      });
      setOutputs([res.outputPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tool-panel">
      <h3>{t('pdfCoverTocTab')}</h3>
      <div className="tool-field-row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickPdf()}>{t('pdfSelectFiles')}</button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{inputPath || t('toolNoFile')}</span>
      </div>
      <div className="tool-field-row" style={{ marginTop: 8 }}>
        <input className="input" placeholder={t('v5CoverTitle')} value={title} onChange={e => setTitle(e.target.value)} />
        <input className="input" placeholder={t('v5CoverSubtitle')} value={subtitle} onChange={e => setSubtitle(e.target.value)} />
        <input className="input" placeholder={t('v5CoverAuthor')} value={author} onChange={e => setAuthor(e.target.value)} />
      </div>
      <textarea
        className="input"
        rows={5}
        style={{ width: '100%', marginTop: 8, fontFamily: 'monospace' }}
        value={tocText}
        onChange={e => setTocText(e.target.value)}
        placeholder={t('v5TocPlaceholder')}
      />
      <div style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !inputPath} onClick={() => void handleGenerate()}>
          {t('v5GenerateBtn')}
        </button>
      </div>
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default CoverTocPanel;
