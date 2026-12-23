import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import type { DocDiffResult, DiffLine, DiffOptions, DiffSegment } from '../../converter/doc-diff';
import { Alert, ChevronDown, ChevronUp, Download, File, Upload } from './Icons';

interface DocDiffViewProps {
  /** 由全局拖拽进入时传入的路径 */
  externalPaths?: string[];
}

type ViewMode = 'side-by-side' | 'unified';

const SegmentedText: React.FC<{ segments?: DiffSegment[]; text?: string }> = ({ segments, text }) => {
  if (!segments) return <>{text || ''}</>;
  return <>{segments.map((seg, i) => {
    const cls = seg.added ? 'diff-word-add' : seg.removed ? 'diff-word-del' : '';
    return cls ? <span key={i} className={cls}>{seg.value}</span> : <React.Fragment key={i}>{seg.value}</React.Fragment>;
  })}</>;
};

const DocDiffView: React.FC<DocDiffViewProps> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [leftPath, setLeftPath] = useState('');
  const [rightPath, setRightPath] = useState('');
  const [options, setOptions] = useState<DiffOptions>({ ignoreTrim: true, ignoreBlankLines: false, ignoreCase: false });
  const [result, setResult] = useState<DocDiffResult | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('side-by-side');
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changeIndex, setChangeIndex] = useState(0);
  const rowRefs = useRef<Map<number, HTMLTableRowElement>>(new Map());

  const runDiff = useCallback(async (l: string, r: string, opts: DiffOptions) => {
    if (!window.electronAPI || !l || !r) return;
    setBusy(true);
    try {
      const diff = await window.electronAPI.docDiff(l, r, opts);
      setResult(diff);
      setChangeIndex(0);
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  }, [toast]);

  const handleExternal = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    if (!leftPath) setLeftPath(paths[0]);
    else if (!rightPath) setRightPath(paths[0]);
  }, [leftPath, rightPath]);

  React.useEffect(() => {
    if (externalPaths && externalPaths.length > 0) handleExternal(externalPaths);
  }, [externalPaths, handleExternal]);

  const selectSlot = async (slot: 'left' | 'right') => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    if (files.length === 0) return;
    if (slot === 'left') setLeftPath(files[0]);
    else setRightPath(files[0]);
  };

  const changeLines = useMemo(
    () => (result?.lines || []).map((line, index) => ({ line, index })).filter(x => x.line.type !== 'equal'),
    [result]
  );

  const visibleLines = useMemo(() => {
    const all = result?.lines || [];
    return all
      .map((line, index) => ({ line, index }))
      .filter(entry => !onlyChanges || entry.line.type !== 'equal');
  }, [result, onlyChanges]);

  const jump = useCallback((delta: number) => {
    if (changeLines.length === 0) return;
    const next = (changeIndex + delta + changeLines.length) % changeLines.length;
    setChangeIndex(next);
    const row = rowRefs.current.get(changeLines[next].index);
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [changeIndex, changeLines]);

  const handleExport = async (format: 'html' | 'pdf') => {
    if (!window.electronAPI || !result || result.truncated) return;
    const name = format === 'html' ? 'diff-report.html' : 'diff-report.pdf';
    const outputPath = await window.electronAPI.selectSavePath(name, [format]);
    if (!outputPath) return;
    try {
      await window.electronAPI.docDiffExport(
        result,
        leftPath.split(/[\\/]/).pop() || 'original',
        rightPath.split(/[\\/]/).pop() || 'revised',
        format,
        outputPath
      );
      toast(t('settingsSaved'), 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const renderLine = (line: DiffLine, index: number, side: 'left' | 'right') => {
    const cls = line.type === 'equal' ? '' : `diff-row-${line.type}`;
    const isChange = line.type !== 'equal';
    const isCurrent = isChange && changeLines[changeIndex]?.index === index;
    const lineNo = side === 'left' ? line.leftLineNo : line.rightLineNo;
    const text = side === 'left' ? line.leftText : line.rightText;
    const isModified = line.type === 'modified';
    return { cls: `${cls}${isCurrent ? ' diff-row-current' : ''}`, lineNo, text, isModified };
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-diff-slots">
        <div className="doc-diff-slot">
          <span className="doc-tools-label">{t('docDiffLeft')}</span>
          <div className="doc-tools-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void selectSlot('left')}><Upload /> {t('docDiffSelect')}</button>
            <span className="doc-tools-path" title={leftPath}>{leftPath || t('docStatsEmpty')}</span>
          </div>
        </div>
        <div className="doc-diff-slot">
          <span className="doc-tools-label">{t('docDiffRight')}</span>
          <div className="doc-tools-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void selectSlot('right')}><Upload /> {t('docDiffSelect')}</button>
            <span className="doc-tools-path" title={rightPath}>{rightPath || t('docStatsEmpty')}</span>
          </div>
        </div>
      </div>

      <div className="doc-tools-row doc-diff-options">
        <div className="segment-group">
          <button type="button" className={`segment-btn ${viewMode === 'side-by-side' ? 'active' : ''}`} onClick={() => setViewMode('side-by-side')}>{t('docDiffSideBySide')}</button>
          <button type="button" className={`segment-btn ${viewMode === 'unified' ? 'active' : ''}`} onClick={() => setViewMode('unified')}>{t('docDiffUnified')}</button>
        </div>
        <label className="doc-check"><input type="checkbox" checked={onlyChanges} onChange={e => setOnlyChanges(e.target.checked)} /> {t('docDiffOnlyChanges')}</label>
        <label className="doc-check"><input type="checkbox" checked={options.ignoreTrim !== false} onChange={e => setOptions(prev => ({ ...prev, ignoreTrim: e.target.checked }))} /> {t('docDiffIgnoreTrim')}</label>
        <label className="doc-check"><input type="checkbox" checked={options.ignoreBlankLines === true} onChange={e => setOptions(prev => ({ ...prev, ignoreBlankLines: e.target.checked }))} /> {t('docDiffIgnoreBlank')}</label>
        <label className="doc-check"><input type="checkbox" checked={options.ignoreCase === true} onChange={e => setOptions(prev => ({ ...prev, ignoreCase: e.target.checked }))} /> {t('docDiffIgnoreCase')}</label>
      </div>

      <div className="doc-tools-row">
        <button type="button" className="btn btn-primary btn-sm" disabled={!leftPath || !rightPath || busy}
          onClick={() => void runDiff(leftPath, rightPath, options)}>
          <File /> {t('docDiffRun')}
        </button>
        {result && !result.truncated && (
          <>
            <button type="button" className="btn btn-secondary btn-sm" disabled={changeLines.length === 0} onClick={() => jump(-1)}>
              <ChevronUp /> {t('docDiffPrev')}
            </button>
            <span className="doc-tools-hint">{t('docDiffChangeIndex', { current: changeLines.length ? changeIndex + 1 : 0, total: changeLines.length })}</span>
            <button type="button" className="btn btn-secondary btn-sm" disabled={changeLines.length === 0} onClick={() => jump(1)}>
              <ChevronDown /> {t('docDiffNext')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('html')}><Download /> {t('docDiffExportHtml')}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('pdf')}><Download /> {t('docDiffExportPdf')}</button>
          </>
        )}
      </div>

      {!result ? (
        <div className="doc-tools-empty"><File size={32} /><span>{t('docDiffEmpty')}</span></div>
      ) : result.truncated ? (
        <div className="doc-diff-warning"><Alert /> {result.warning}</div>
      ) : (
        <>
          <div className="doc-stats-banner">
            {changeLines.length === 0 ? t('docDiffNoChanges') : t('docDiffSummary', {
              added: result.summary.addedLines, removed: result.summary.removedLines,
              modified: result.summary.modifiedLines, unchanged: result.summary.unchangedLines
            })}
          </div>
          <div className="doc-diff-viewport">
            {viewMode === 'side-by-side' ? (
              <table className="doc-diff-table">
                <thead><tr><th className="ln" /><th className="mark" /><th>{t('docDiffLeft')}</th><th className="ln" /><th className="mark" /><th>{t('docDiffRight')}</th></tr></thead>
                <tbody>
                  {visibleLines.map(({ line, index: actualIndex }, vi) => {
                    const l = renderLine(line, actualIndex, 'left');
                    const r = renderLine(line, actualIndex, 'right');
                    return (
                      <tr key={vi} ref={el => { if (el) rowRefs.current.set(actualIndex, el); }} className={`${l.cls} ${r.cls}`}>
                        <td className="ln">{l.lineNo ?? ''}</td>
                        <td className="mark">{line.type === 'removed' ? '-' : line.type === 'added' ? '+' : line.type === 'modified' ? '~' : ''}</td>
                        <td>{l.isModified ? <SegmentedText segments={line.segments} /> : l.text}</td>
                        <td className="ln">{r.lineNo ?? ''}</td>
                        <td className="mark">{line.type === 'added' ? '+' : line.type === 'modified' ? '~' : ''}</td>
                        <td>{r.text}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="doc-diff-table">
                <thead><tr><th className="ln" /><th className="ln" /><th className="mark" /><th>内容</th></tr></thead>
                <tbody>
                  {visibleLines.map(({ line, index: actualIndex }, vi) => {
                    const cls = line.type === 'equal' ? '' : `diff-row-${line.type}${changeLines[changeIndex]?.index === actualIndex ? ' diff-row-current' : ''}`;
                    const text = line.type === 'removed' ? line.leftText : (line.rightText ?? line.leftText);
                    return (
                      <tr key={vi} ref={el => { if (el) rowRefs.current.set(actualIndex, el); }} className={cls}>
                        <td className="ln">{line.leftLineNo ?? ''}</td>
                        <td className="ln">{line.rightLineNo ?? ''}</td>
                        <td className="mark">{line.type === 'removed' ? '-' : line.type === 'added' ? '+' : line.type === 'modified' ? '~' : ''}</td>
                        <td>{line.type === 'modified' ? <SegmentedText segments={line.segments} /> : text}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default DocDiffView;
