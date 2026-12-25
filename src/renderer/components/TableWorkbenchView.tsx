import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { TableExportFormat, TableInspectResult } from '../../converter/table-workbench';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';
import ToolFileList from './pdf-tools/ToolFileList';

type WorkbenchTab = 'merge' | 'split' | 'clean';

/** v3.6 阶段 2：离线表格数据工坊（Excel / CSV / TSV / JSON 合并、拆分、清洗去重） */
const TableWorkbenchView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<WorkbenchTab>('merge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [summary, setSummary] = useState<string | null>(null);

  // Merge state
  const [mergeFiles, setMergeFiles] = useState<string[]>(() =>
    (externalPaths || []).filter(p => /\.(xlsx|xlsm|csv|tsv|json)$/i.test(p))
  );
  // v3.7 阶段 3：「继续处理」预填（含组件已挂载时再次接力）
  useEffect(() => {
    if (!externalPaths || externalPaths.length === 0) return;
    const tables = externalPaths.filter(p => /\.(xlsx|xlsm|csv|tsv|json)$/i.test(p));
    if (tables.length > 0) setMergeFiles(prev => Array.from(new Set([...prev, ...tables])));
  }, [externalPaths]);
  const [mergeMode, setMergeMode] = useState<'vertical' | 'multi-sheet'>('vertical');
  const [includeSourceCol, setIncludeSourceCol] = useState(true);
  const [exportFormat, setExportFormat] = useState<TableExportFormat>('xlsx');
  const [escapeFormula, setEscapeFormula] = useState(true);

  // Split & Clean shared source
  const [sourceFile, setSourceFile] = useState('');
  const [inspected, setInspected] = useState<TableInspectResult | null>(null);
  const [splitMode, setSplitMode] = useState<'by-column' | 'by-rows'>('by-column');
  const [splitColumn, setSplitColumn] = useState('');
  const [rowsPerFile, setRowsPerFile] = useState(5000);
  const [packAsZip, setPackAsZip] = useState(false);

  // Clean options
  const [dedupeCols, setDedupeCols] = useState<string[]>([]);
  const [dedupeKeep, setDedupeKeep] = useState<'first' | 'last'>('first');
  const [removeEmptyRows, setRemoveEmptyRows] = useState(true);
  const [trimWhitespace, setTrimWhitespace] = useState(true);

  const pickTableFiles = async (multiple: boolean): Promise<string[]> => {
    const picked = await window.electronAPI?.selectFiles();
    const tables = (picked || []).filter(p => /\.(xlsx|xlsm|csv|tsv|json)$/i.test(p));
    return multiple ? tables : tables.slice(0, 1);
  };

  const loadSource = async () => {
    const picked = await pickTableFiles(false);
    if (picked.length === 0 || !window.electronAPI) return;
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const info = await window.electronAPI.tableInspect(picked[0]);
      setSourceFile(picked[0]);
      setInspected(info);
      setSplitColumn(info.columns[0] || '');
      setDedupeCols([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMerge = async () => {
    if (mergeFiles.length < 2 || !window.electronAPI) return;
    const ext = mergeMode === 'multi-sheet' ? 'xlsx' : (exportFormat === 'xlsx' ? 'xlsx' : exportFormat === 'tsv' ? 'tsv' : exportFormat === 'json' ? 'json' : 'csv');
    const out = await window.electronAPI.selectSavePath(`merged-table.${ext}`, [ext]);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.tableMerge({
        inputPaths: mergeFiles,
        mode: mergeMode,
        outputPath: out,
        format: exportFormat,
        includeSourceColumn: includeSourceCol,
        escapeFormulaInjection: escapeFormula
      });
      setOutputs([res.outputPath]);
      setSummary(t('tableMergeDone', { files: res.fileCount, rows: res.totalRows }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSplit = async () => {
    if (!sourceFile || !window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (!dir) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.tableSplit({
        inputPath: sourceFile,
        sheetName: inspected?.sheetName,
        mode: splitMode,
        columnName: splitColumn,
        rowsPerFile,
        outputDir: dir,
        format: exportFormat,
        packAsZip,
        escapeFormulaInjection: escapeFormula
      });
      setOutputs(res.zipPath ? [res.zipPath, ...res.outputs] : res.outputs);
      setSummary(t('tableSplitDone', { count: res.fileCount, rows: res.totalRows }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClean = async () => {
    if (!sourceFile || !window.electronAPI) return;
    const ext = exportFormat === 'xlsx' ? 'xlsx' : exportFormat === 'tsv' ? 'tsv' : exportFormat === 'json' ? 'json' : 'csv';
    const out = await window.electronAPI.selectSavePath(`cleaned-table.${ext}`, [ext]);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.tableClean({
        inputPath: sourceFile,
        sheetName: inspected?.sheetName,
        outputPath: out,
        format: exportFormat,
        dedupeColumns: dedupeCols,
        dedupeKeep,
        removeEmptyRows,
        trimWhitespace,
        escapeFormulaInjection: escapeFormula
      });
      setOutputs([res.outputPath]);
      setSummary(t('tableCleanDone', { before: res.inputRows, after: res.outputRows, dupes: res.removedDuplicates }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('tableWorkbenchIntro')}</p>
        <div className="tabs" role="tablist">
          {(['merge', 'split', 'clean'] as WorkbenchTab[]).map(key => (
            <div
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={`tab ${tab === key ? 'active' : ''}`}
              onClick={() => { setTab(key); setError(null); setSummary(null); }}
            >
              {key === 'merge' ? t('tableTabMerge') : key === 'split' ? t('tableTabSplit') : t('tableTabClean')}
            </div>
          ))}
        </div>
      </div>

      {tab === 'merge' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="doc-tools-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const picked = await pickTableFiles(true);
                if (picked.length > 0) setMergeFiles(prev => Array.from(new Set([...prev, ...picked])));
              }}
            >{t('tableSelectFiles')}</button>
            {mergeFiles.length > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMergeFiles([])}>
                {t('toolClear')}
              </button>
            )}
          </div>
          {mergeFiles.length > 0 && (
            <ToolFileList t={t} files={mergeFiles} onRemove={i => setMergeFiles(prev => prev.filter((_, idx) => idx !== i))} />
          )}
          <div className="doc-tools-row">
            <label>
              {t('tableMergeMode')}
              <select className="select" value={mergeMode} onChange={e => setMergeMode(e.target.value as 'vertical' | 'multi-sheet')}>
                <option value="vertical">{t('tableMergeVertical')}</option>
                <option value="multi-sheet">{t('tableMergeMultiSheet')}</option>
              </select>
            </label>
            {mergeMode === 'vertical' && (
              <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
                <input type="checkbox" checked={includeSourceCol} onChange={e => setIncludeSourceCol(e.target.checked)} />
                <span>{t('tableIncludeSourceCol')}</span>
              </label>
            )}
          </div>
          <div className="doc-tools-row">
            <button type="button" className="btn btn-primary" disabled={busy || mergeFiles.length < 2} onClick={() => void handleMerge()}>
              {t('tableRunMerge')}
            </button>
          </div>
        </div>
      )}

      {(tab === 'split' || tab === 'clean') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="doc-tools-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadSource()}>
              {t('tableSelectSingle')}
            </button>
            <span className="doc-tools-path" title={sourceFile}>
              {inspected ? `${sourceFile} (${inspected.rowCount} rows / ${inspected.columns.length} cols)` : t('docStatsEmpty')}
            </span>
          </div>

          {tab === 'split' && inspected && (
            <>
              <div className="doc-tools-row">
                <label>
                  {t('tableSplitMode')}
                  <select className="select" value={splitMode} onChange={e => setSplitMode(e.target.value as 'by-column' | 'by-rows')}>
                    <option value="by-column">{t('tableSplitByCol')}</option>
                    <option value="by-rows">{t('tableSplitByRows')}</option>
                  </select>
                </label>
                {splitMode === 'by-column' ? (
                  <label>
                    {t('tableSplitColumn')}
                    <select className="select" value={splitColumn} onChange={e => setSplitColumn(e.target.value)}>
                      {inspected.columns.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                ) : (
                  <label>
                    {t('tableRowsPerFile')}
                    <input className="input" type="number" min={1} value={rowsPerFile} onChange={e => setRowsPerFile(Number(e.target.value))} />
                  </label>
                )}
                <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
                  <input type="checkbox" checked={packAsZip} onChange={e => setPackAsZip(e.target.checked)} />
                  <span>{t('mailMergePackZip')}</span>
                </label>
              </div>
              <div className="doc-tools-row">
                <button type="button" className="btn btn-primary" disabled={busy || !sourceFile} onClick={() => void handleSplit()}>
                  {t('tableRunSplit')}
                </button>
              </div>
            </>
          )}

          {tab === 'clean' && inspected && (
            <>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>{t('tableDedupeColumns')}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {inspected.columns.map(col => (
                    <label key={col} className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={dedupeCols.includes(col)}
                        onChange={e => setDedupeCols(prev => e.target.checked ? [...prev, col] : prev.filter(c => c !== col))}
                      />
                      <span>{col}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="doc-tools-row">
                <label>
                  {t('tableDedupeKeep')}
                  <select className="select" value={dedupeKeep} onChange={e => setDedupeKeep(e.target.value as 'first' | 'last')}>
                    <option value="first">{t('tableKeepFirst')}</option>
                    <option value="last">{t('tableKeepLast')}</option>
                  </select>
                </label>
                <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
                  <input type="checkbox" checked={removeEmptyRows} onChange={e => setRemoveEmptyRows(e.target.checked)} />
                  <span>{t('tableRemoveEmpty')}</span>
                </label>
                <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
                  <input type="checkbox" checked={trimWhitespace} onChange={e => setTrimWhitespace(e.target.checked)} />
                  <span>{t('tableTrimWhitespace')}</span>
                </label>
              </div>
              <div className="doc-tools-row">
                <button type="button" className="btn btn-primary" disabled={busy || !sourceFile} onClick={() => void handleClean()}>
                  {t('tableRunClean')}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="doc-tools-row" style={{ marginTop: 12 }}>
        <label>
          {t('mailMergeTarget')}
          <select className="select" value={exportFormat} onChange={e => setExportFormat(e.target.value as TableExportFormat)}>
            <option value="xlsx">XLSX</option>
            <option value="csv-utf8-bom">CSV (UTF-8 BOM)</option>
            <option value="csv-utf8">CSV (UTF-8)</option>
            <option value="tsv">TSV</option>
            <option value="json">JSON</option>
          </select>
        </label>
        <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
          <input type="checkbox" checked={escapeFormula} onChange={e => setEscapeFormula(e.target.checked)} />
          <span>{t('tableEscapeFormula')}</span>
        </label>
      </div>

      {summary && <div style={{ marginTop: 10, fontSize: 13, color: 'var(--color-primary)' }}>{summary}</div>}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default TableWorkbenchView;
