import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import ToolFileList from './pdf-tools/ToolFileList';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

/** v5.0：多图网格联系表拼图面板（PNG / A4 PDF） */
const ContactSheetView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<string[]>(() => externalPaths || []);
  useEffect(() => {
    if (externalPaths && externalPaths.length > 0) {
      setFiles(prev => Array.from(new Set([...prev, ...externalPaths])));
    }
  }, [externalPaths]);
  const [cols, setCols] = useState(3);
  const [rows, setRows] = useState(3);
  const [format, setFormat] = useState<'png' | 'pdf'>('pdf');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pickFiles = async () => {
    const picked = await window.electronAPI?.selectFiles();
    if (picked && picked.length > 0) setFiles(prev => Array.from(new Set([...prev, ...picked])));
  };

  const handleBuild = async () => {
    if (files.length === 0 || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath(`contact-sheet.${format}`, [format]);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.imageContactSheet({
        inputPaths: files,
        outputPath: out,
        format,
        columns: cols,
        rows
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
        <p className="doc-tools-intro">{t('v5ContactSheetIntro')}</p>
        <div className="doc-tools-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickFiles()}>{t('pdfSelectFiles')}</button>
          <select className="select" value={`${cols}x${rows}`} onChange={e => { const [c, r] = e.target.value.split('x').map(Number); setCols(c); setRows(r); }}>
            <option value="2x2">2×2</option>
            <option value="3x3">3×3</option>
            <option value="4x4">4×4</option>
          </select>
          <select className="select" value={format} onChange={e => setFormat(e.target.value as 'png' | 'pdf')}>
            <option value="pdf">PDF</option>
            <option value="png">PNG</option>
          </select>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || files.length === 0} onClick={() => void handleBuild()}>
            {t('v5GenerateBtn')}
          </button>
        </div>
      </div>
      {files.length > 0 && (
        <ToolFileList t={t} files={files} onRemove={i => setFiles(prev => prev.filter((_, idx) => idx !== i))} />
      )}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default ContactSheetView;
