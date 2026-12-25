import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nProvider';
import type { PdfVisualDiffResult } from '../../../converter/pdf-visual-diff';
import ToolPanelShell from './ToolPanelShell';
import ToolOutputBanner from './ToolOutputBanner';

/** v3.6 阶段 1：PDF 逐页视觉对比（像素级红蓝高亮与报告导出） */
const VisualDiffPanel: React.FC<{ initialLeftPath?: string; initialRightPath?: string }> = ({ initialLeftPath, initialRightPath }) => {
  const { t } = useTranslation();
  const [leftPath, setLeftPath] = useState('');
  const [rightPath, setRightPath] = useState('');
  const [pageRanges, setPageRanges] = useState('');
  const [tolerance, setTolerance] = useState(24);
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [viewMode, setViewMode] = useState<'overlay' | 'side-by-side'>('overlay');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [result, setResult] = useState<PdfVisualDiffResult | null>(null);
  const [activePage, setActivePage] = useState<number | null>(null);

  // v3.7 阶段 3：「继续处理」按角色（旧版/新版）预填左右文件
  useEffect(() => {
    if (initialLeftPath && /\.pdf$/i.test(initialLeftPath)) setLeftPath(initialLeftPath);
  }, [initialLeftPath]);
  useEffect(() => {
    if (initialRightPath && /\.pdf$/i.test(initialRightPath)) setRightPath(initialRightPath);
  }, [initialRightPath]);

  const pickPdf = async (setter: (p: string) => void) => {
    const picked = await window.electronAPI?.selectFiles();
    const pdf = picked?.find(p => p.toLowerCase().endsWith('.pdf'));
    if (pdf) setter(pdf);
  };

  const handleCompare = async (exportReportPdf: boolean) => {
    if (!leftPath || !rightPath || !window.electronAPI) return;
    let outputPdfPath: string | undefined;
    if (exportReportPdf) {
      outputPdfPath = await window.electronAPI.selectSavePath('pdf-visual-diff-report.pdf', ['pdf']);
      if (!outputPdfPath) return;
    }
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.pdfVisualDiff({
        leftPath,
        rightPath,
        pageRanges: pageRanges.trim() || undefined,
        tolerance,
        includePreviews: true,
        outputPdfPath,
        onlyChangedPages: onlyChanged
      });
      setResult(res);
      const firstChanged = res.pages.find(p => p.status !== 'identical') || res.pages[0];
      setActivePage(firstChanged ? firstChanged.page : null);
      if (res.outputPdfPath) setOutputs([res.outputPdfPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const visiblePages = result
    ? (onlyChanged ? result.pages.filter(p => p.status !== 'identical') : result.pages)
    : [];
  const current = result?.pages.find(p => p.page === activePage) || visiblePages[0] || null;

  return (
    <ToolPanelShell
      title={t('pdfVisualDiffTab')}
      desc={t('pdfVisualDiffDesc')}
      actions={(
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-primary" disabled={busy || !leftPath || !rightPath} onClick={() => void handleCompare(false)}>
            {t('pdfVisualDiffRun')}
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy || !leftPath || !rightPath} onClick={() => void handleCompare(true)}>
            {t('pdfVisualDiffExportPdf')}
          </button>
        </div>
      )}
    >
      <div className="tool-field-row" style={{ alignItems: 'center' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickPdf(setLeftPath)}>
          {t('pdfVisualDiffPickLeft')}
        </button>
        <span className="doc-tools-path" title={leftPath}>{leftPath || t('pdfFormNoFile')}</span>
      </div>
      <div className="tool-field-row" style={{ alignItems: 'center', marginTop: 8 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickPdf(setRightPath)}>
          {t('pdfVisualDiffPickRight')}
        </button>
        <span className="doc-tools-path" title={rightPath}>{rightPath || t('pdfFormNoFile')}</span>
      </div>

      <div className="tool-field-row" style={{ marginTop: 10 }}>
        <label style={{ flex: 1 }}>
          {t('ocrPdfRange')}
          <input className="input" value={pageRanges} placeholder="1-10" onChange={e => setPageRanges(e.target.value)} />
        </label>
        <label style={{ width: 160 }}>
          {t('pdfVisualDiffTolerance')} ({tolerance})
          <input type="range" min={0} max={80} value={tolerance} onChange={e => setTolerance(Number(e.target.value))} />
        </label>
        <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
          <input type="checkbox" checked={onlyChanged} onChange={e => setOnlyChanged(e.target.checked)} />
          <span>{t('pdfVisualDiffOnlyChanged')}</span>
        </label>
      </div>

      {result && (
        <div style={{ marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 13 }}>
              {t('pdfVisualDiffSummary', { total: result.comparedPages, changed: result.changedPageCount })}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className={`btn btn-sm ${viewMode === 'overlay' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setViewMode('overlay')}>
                {t('pdfVisualDiffOverlay')}
              </button>
              <button type="button" className={`btn btn-sm ${viewMode === 'side-by-side' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setViewMode('side-by-side')}>
                {t('pdfVisualDiffSideBySide')}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {visiblePages.map(p => (
              <button
                key={p.page}
                type="button"
                className={`btn btn-sm ${current?.page === p.page ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setActivePage(p.page)}
              >
                P{p.page} ({p.diffPercent}%)
              </button>
            ))}
          </div>

          {current && (
            viewMode === 'overlay' && current.diffDataUrl ? (
              <img src={current.diffDataUrl} alt={`Diff P${current.page}`} style={{ maxWidth: '100%', border: '1px solid var(--border-color)', borderRadius: 6 }} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {current.leftDataUrl && <img src={current.leftDataUrl} alt={`Left P${current.page}`} style={{ width: '100%', border: '1px solid var(--border-color)', borderRadius: 6 }} />}
                {current.rightDataUrl && <img src={current.rightDataUrl} alt={`Right P${current.page}`} style={{ width: '100%', border: '1px solid var(--border-color)', borderRadius: 6 }} />}
              </div>
            )
          )}
        </div>
      )}

      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </ToolPanelShell>
  );
};

export default VisualDiffPanel;
