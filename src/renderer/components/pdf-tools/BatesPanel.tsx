import React, { useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type { BatesPosition } from '../../../converter/pdf-bates';
import ToolPanelShell from './ToolPanelShell';
import ToolOutputBanner from './ToolOutputBanner';
import ToolFileList from './ToolFileList';

/** v3.8 阶段 1：PDF 跨文档连续贝茨编号面板 */
const BatesPanel: React.FC = () => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<string[]>([]);
  const [prefix, setPrefix] = useState('DOC-');
  const [suffix, setSuffix] = useState('');
  const [digits, setDigits] = useState(6);
  const [startNumber, setStartNumber] = useState(1);
  const [position, setPosition] = useState<BatesPosition>('bottom-right');
  const [mirrorEven, setMirrorEven] = useState(false);
  const [skipFirst, setSkipFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [summary, setSummary] = useState<string | null>(null);

  const pickPdfs = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const pdfs = (picked || []).filter(p => p.toLowerCase().endsWith('.pdf'));
    if (pdfs.length > 0) setFiles(prev => Array.from(new Set([...prev, ...pdfs])));
  };

  const handleRun = async () => {
    if (files.length === 0 || !window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (!dir) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    setSummary(null);
    try {
      const res = await window.electronAPI.pdfBatesNumbering({
        inputPaths: files,
        outputDir: dir,
        prefix,
        suffix,
        digits,
        startNumber,
        position,
        mirrorEvenPages: mirrorEven,
        skipFirstPage: skipFirst,
        exportIndexCsv: true
      });
      const list = res.files.map(f => f.outputPath);
      if (res.indexCsvPath) list.unshift(res.indexCsvPath);
      setOutputs(list);
      setSummary(t('pdfBatesDone', { files: res.files.length, pages: res.totalNumberedPages }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolPanelShell
      title={t('pdfBatesTab')}
      desc={t('pdfBatesDesc')}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || files.length === 0} onClick={() => void handleRun()}>
          {t('pdfBatesRun')}
        </button>
      )}
    >
      <div className="tool-field-row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickPdfs()}>{t('pdfSelectFiles')}</button>
        {files.length > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFiles([])}>{t('toolClear')}</button>
        )}
      </div>
      {files.length > 0 && (
        <ToolFileList t={t} files={files} onRemove={i => setFiles(prev => prev.filter((_, idx) => idx !== i))} />
      )}

      <div className="tool-field-row" style={{ marginTop: 10 }}>
        <label>
          {t('pdfBatesPrefix')}
          <input className="input" value={prefix} onChange={e => setPrefix(e.target.value)} />
        </label>
        <label>
          {t('pdfBatesSuffix')}
          <input className="input" value={suffix} onChange={e => setSuffix(e.target.value)} />
        </label>
        <label style={{ width: 90 }}>
          {t('pdfBatesDigits')}
          <input className="input" type="number" min={1} max={12} value={digits} onChange={e => setDigits(Number(e.target.value))} />
        </label>
        <label style={{ width: 110 }}>
          {t('pdfBatesStart')}
          <input className="input" type="number" min={0} value={startNumber} onChange={e => setStartNumber(Number(e.target.value))} />
        </label>
      </div>

      <div className="tool-field-row" style={{ marginTop: 10 }}>
        <label>
          {t('pdfBatesPosition')}
          <select className="select" value={position} onChange={e => setPosition(e.target.value as BatesPosition)}>
            <option value="bottom-right">Bottom Right</option>
            <option value="bottom-center">Bottom Center</option>
            <option value="bottom-left">Bottom Left</option>
            <option value="top-right">Top Right</option>
            <option value="top-center">Top Center</option>
            <option value="top-left">Top Left</option>
          </select>
        </label>
        <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
          <input type="checkbox" checked={mirrorEven} onChange={e => setMirrorEven(e.target.checked)} />
          <span>{t('pdfBatesMirror')}</span>
        </label>
        <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
          <input type="checkbox" checked={skipFirst} onChange={e => setSkipFirst(e.target.checked)} />
          <span>{t('pdfBatesSkipFirst')}</span>
        </label>
      </div>

      {summary && <div style={{ marginTop: 10, fontSize: 13, color: 'var(--color-primary)' }}>{summary}</div>}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </ToolPanelShell>
  );
};

export default BatesPanel;
