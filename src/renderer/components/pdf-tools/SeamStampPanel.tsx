import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import ToolOutputBanner from './ToolOutputBanner';

interface SeamStampPanelProps {
  pendingInputPath?: string;
  onConsumePendingInput?: () => void;
}

/** v5.2：PDF 骑缝章自动切片与多页盖章可视化面板 */
const SeamStampPanel: React.FC<SeamStampPanelProps> = ({ pendingInputPath, onConsumePendingInput }) => {
  const { t } = useTranslation();
  const [inputPath, setInputPath] = useState('');
  const [stampImagePath, setStampImagePath] = useState('');
  const [edge, setEdge] = useState<'right' | 'left'>('right');
  const [skipFirstPage, setSkipFirstPage] = useState(false);
  const [skipLastPage, setSkipLastPage] = useState(false);
  const [stampHeightPt, setStampHeightPt] = useState(110);
  const [verticalRatio, setVerticalRatio] = useState(0.5);
  const [opacity, setOpacity] = useState(0.85);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  useEffect(() => {
    if (pendingInputPath) {
      setInputPath(pendingInputPath);
      onConsumePendingInput?.();
    }
  }, [pendingInputPath, onConsumePendingInput]);

  const pickPdf = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const pdf = picked?.find(p => p.toLowerCase().endsWith('.pdf'));
    if (pdf) setInputPath(pdf);
  };

  const pickStamp = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const img = picked?.find(p => /\.(png|jpe?g|webp)$/i.test(p));
    if (img) setStampImagePath(img);
  };

  const handleRun = async () => {
    if (!inputPath || !stampImagePath || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath('seam-stamped.pdf', ['pdf']);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.pdfSeamStamp({
        inputPath,
        stampImagePath,
        outputPath: out,
        edge,
        skipFirstPage,
        skipLastPage,
        stampHeightPt,
        verticalRatio,
        opacity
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
      <h3>{t('pdfSeamStampTab')}</h3>
      <div className="tool-field-row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickPdf()}>{t('pdfSelectFiles')}</button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{inputPath || t('toolNoFile')}</span>
      </div>
      <div className="tool-field-row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickStamp()}>{t('seamStampSelectStamp')}</button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{stampImagePath || t('toolNoFile')}</span>
      </div>
      <div className="tool-field-row" style={{ marginTop: 10, flexWrap: 'wrap', gap: 12 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span>{t('seamStampEdge')}</span>
          <select className="select" value={edge} onChange={e => setEdge(e.target.value as 'right' | 'left')}>
            <option value="right">{t('seamStampEdgeRight')}</option>
            <option value="left">{t('seamStampEdgeLeft')}</option>
          </select>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span>{t('seamStampHeight')}</span>
          <input className="input" type="number" min={30} max={300} style={{ width: 76 }} value={stampHeightPt} onChange={e => setStampHeightPt(Number(e.target.value) || 110)} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span>{t('seamStampOpacity')}</span>
          <input className="input" type="number" min={0.1} max={1} step={0.05} style={{ width: 72 }} value={opacity} onChange={e => setOpacity(Number(e.target.value) || 0.85)} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span>Y (0.05-0.95)</span>
          <input className="input" type="number" min={0.05} max={0.95} step={0.05} style={{ width: 72 }} value={verticalRatio} onChange={e => setVerticalRatio(Number(e.target.value) || 0.5)} />
        </label>
      </div>
      <div className="tool-field-row" style={{ marginTop: 8, gap: 16 }}>
        <label className="checkbox-label">
          <input type="checkbox" checked={skipFirstPage} onChange={e => setSkipFirstPage(e.target.checked)} />
          <span>{t('seamStampSkipFirst')}</span>
        </label>
        <label className="checkbox-label">
          <input type="checkbox" checked={skipLastPage} onChange={e => setSkipLastPage(e.target.checked)} />
          <span>{t('seamStampSkipLast')}</span>
        </label>
      </div>
      <div style={{ marginTop: 10 }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !inputPath || !stampImagePath} onClick={() => void handleRun()}>
          {t('seamStampRun')}
        </button>
      </div>
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default SeamStampPanel;
