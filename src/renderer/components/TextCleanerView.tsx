import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';

/** v5.0：文本与 OCR 多维清洗工坊 */
const TextCleanerView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [stats, setStats] = useState<string | null>(null);
  const [trimLines, setTrimLines] = useState(true);
  const [removeEmptyLines, setRemoveEmptyLines] = useState(true);
  const [deduplicateLines, setDeduplicateLines] = useState(true);
  const [mergeWrappedLines, setMergeWrappedLines] = useState(false);

  useEffect(() => {
    const first = externalPaths?.[0];
    if (!first || !window.electronAPI?.editRead) return;
    window.electronAPI.editRead(first).then(res => {
      if (res?.content) setInput(res.content);
    }).catch(() => {});
  }, [externalPaths]);

  const handleClean = async () => {
    if (!window.electronAPI) return;
    const res = await window.electronAPI.textClean(input, {
      trimLines, removeEmptyLines, deduplicateLines, mergeWrappedLines
    });
    setOutput(res.output);
    setStats(`${res.inputLines} → ${res.outputLines} (-${res.removedLines})`);
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('v5TextCleanerIntro')}</p>
        <div className="doc-tools-row" style={{ flexWrap: 'wrap' }}>
          <label className="checkbox-label"><input type="checkbox" checked={trimLines} onChange={e => setTrimLines(e.target.checked)} /><span>Trim</span></label>
          <label className="checkbox-label"><input type="checkbox" checked={removeEmptyLines} onChange={e => setRemoveEmptyLines(e.target.checked)} /><span>No Empty</span></label>
          <label className="checkbox-label"><input type="checkbox" checked={deduplicateLines} onChange={e => setDeduplicateLines(e.target.checked)} /><span>Dedupe</span></label>
          <label className="checkbox-label"><input type="checkbox" checked={mergeWrappedLines} onChange={e => setMergeWrappedLines(e.target.checked)} /><span>Merge Lines</span></label>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleClean()}>{t('v5GenerateBtn')}</button>
          {stats && <span style={{ fontSize: 12, color: 'var(--color-primary)' }}>{stats}</span>}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
        <textarea className="input" rows={10} value={input} onChange={e => setInput(e.target.value)} placeholder="Input..." />
        <textarea className="input" rows={10} value={output} readOnly placeholder="Output..." />
      </div>
    </div>
  );
};

export default TextCleanerView;
