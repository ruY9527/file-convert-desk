import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import ToolOutputBanner from './ToolOutputBanner';

/** v5.0：双 PDF 横向并排对照合成面板 */
const SideBySidePanel: React.FC<{ initialLeftPath?: string; initialRightPath?: string }> = ({ initialLeftPath, initialRightPath }) => {
  const { t } = useTranslation();
  const [leftPath, setLeftPath] = useState(initialLeftPath || '');
  const [rightPath, setRightPath] = useState(initialRightPath || '');
  useEffect(() => {
    if (initialLeftPath) setLeftPath(initialLeftPath);
  }, [initialLeftPath]);
  useEffect(() => {
    if (initialRightPath) setRightPath(initialRightPath);
  }, [initialRightPath]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pick = async (setter: (p: string) => void) => {
    const picked = await window.electronAPI?.selectFiles();
    if (picked?.[0]) setter(picked[0]);
  };

  const handleMerge = async () => {
    if (!leftPath || !rightPath || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath('side-by-side.pdf', ['pdf']);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.pdfSideBySide({ leftPath, rightPath, outputPath: out });
      setOutputs([res.outputPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tool-panel">
      <h3>{t('pdfSideBySideTab')}</h3>
      <div className="tool-field-row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pick(setLeftPath)}>A</button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{leftPath || t('toolNoFile')}</span>
      </div>
      <div className="tool-field-row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pick(setRightPath)}>B</button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{rightPath || t('toolNoFile')}</span>
      </div>
      <div style={{ marginTop: 10 }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !leftPath || !rightPath} onClick={() => void handleMerge()}>
          {t('v5GenerateBtn')}
        </button>
      </div>
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default SideBySidePanel;
