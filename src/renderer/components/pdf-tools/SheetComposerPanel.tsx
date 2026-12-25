import React, { useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import ToolPanelShell from './ToolPanelShell';
import ToolOutputBanner from './ToolOutputBanner';
import ToolFileList from './ToolFileList';

type ComposerMode = 'id-card' | 'receipt-grid';

/** v3.8 阶段 1：身份证 85.6×54mm 真实比例与发票 1/2/4/6/9 宫格 A4 拼版面板 */
const SheetComposerPanel: React.FC = () => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<ComposerMode>('id-card');
  const [frontPath, setFrontPath] = useState('');
  const [backPath, setBackPath] = useState('');
  const [drawBorder, setDrawBorder] = useState(true);
  const [receiptFiles, setReceiptFiles] = useState<string[]>([]);
  const [perSheet, setPerSheet] = useState<1 | 2 | 4 | 6 | 9>(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pickImage = async (setter: (p: string) => void) => {
    const picked = await window.electronAPI?.selectFiles();
    const img = picked?.find(p => /\.(png|jpe?g|webp|bmp)$/i.test(p));
    if (img) setter(img);
  };

  const handleRun = async () => {
    if (!window.electronAPI) return;
    const defaultName = mode === 'id-card' ? 'id-card-a4.pdf' : 'receipts-a4.pdf';
    const out = await window.electronAPI.selectSavePath(defaultName, ['pdf']);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      if (mode === 'id-card') {
        const res = await window.electronAPI.pdfComposeIdCard({
          frontImagePath: frontPath,
          backImagePath: backPath || undefined,
          outputPath: out,
          drawBorder
        });
        setOutputs([res]);
      } else {
        const res = await window.electronAPI.pdfComposeReceipts({
          inputPaths: receiptFiles,
          outputPath: out,
          perSheet,
          drawCutLines: drawBorder
        });
        setOutputs([res.outputPath]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolPanelShell
      title={t('pdfSheetComposerTab')}
      desc={t('pdfSheetComposerDesc')}
      actions={(
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || (mode === 'id-card' ? !frontPath : receiptFiles.length === 0)}
          onClick={() => void handleRun()}
        >
          {t('pdfSheetComposerRun')}
        </button>
      )}
    >
      <div className="tabs" role="tablist" style={{ marginBottom: 12 }}>
        <div role="tab" aria-selected={mode === 'id-card'} className={`tab ${mode === 'id-card' ? 'active' : ''}`} onClick={() => setMode('id-card')}>
          {t('pdfSheetModeIdCard')}
        </div>
        <div role="tab" aria-selected={mode === 'receipt-grid'} className={`tab ${mode === 'receipt-grid' ? 'active' : ''}`} onClick={() => setMode('receipt-grid')}>
          {t('pdfSheetModeReceipts')}
        </div>
      </div>

      {mode === 'id-card' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="tool-field-row" style={{ alignItems: 'center' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickImage(setFrontPath)}>
              {t('pdfSheetPickFront')}
            </button>
            <span className="doc-tools-path" title={frontPath}>{frontPath || t('pdfFormNoFile')}</span>
          </div>
          <div className="tool-field-row" style={{ alignItems: 'center' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickImage(setBackPath)}>
              {t('pdfSheetPickBack')}
            </button>
            <span className="doc-tools-path" title={backPath}>{backPath || t('pdfPipelineOptional')}</span>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="tool-field-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const picked = await window.electronAPI?.selectFiles();
                const ok = (picked || []).filter(p => /\.(pdf|png|jpe?g|webp|bmp)$/i.test(p));
                if (ok.length > 0) setReceiptFiles(prev => Array.from(new Set([...prev, ...ok])));
              }}
            >{t('pdfSelectFiles')}</button>
            {receiptFiles.length > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReceiptFiles([])}>{t('toolClear')}</button>
            )}
            <label style={{ marginLeft: 'auto' }}>
              {t('pdfSheetPerSheet')}
              <select className="select" value={perSheet} onChange={e => setPerSheet(Number(e.target.value) as 1 | 2 | 4 | 6 | 9)}>
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={4}>4</option>
                <option value={6}>6</option>
                <option value={9}>9</option>
              </select>
            </label>
          </div>
          {receiptFiles.length > 0 && (
            <ToolFileList t={t} files={receiptFiles} onRemove={i => setReceiptFiles(prev => prev.filter((_, idx) => idx !== i))} />
          )}
        </div>
      )}

      <label className="checkbox-label" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={drawBorder} onChange={e => setDrawBorder(e.target.checked)} />
        <span>{t('pdfSheetDrawBorder')}</span>
      </label>

      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </ToolPanelShell>
  );
};

export default SheetComposerPanel;
