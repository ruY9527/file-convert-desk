import React, { useCallback, useEffect, useState } from 'react';
import type {
  DocReplaceDryRunItem, DocReplaceResult, DocSearchHit, DocSearchResult
} from '../../converter/doc-search';
import { useTranslation } from '../../i18n/I18nProvider';
import { Alert, Download, File, Folder, Search, Trash, Upload } from './Icons';
import { useToast } from './ToastProvider';

interface DocSearchViewProps {
  /** 由全局拖拽/外部带入的文件或目录 */
  externalPaths?: string[];
}

function parseExtensions(raw: string): string[] | undefined {
  const list = raw
    .split(/[,\s，、;；]+/)
    .map(item => item.trim().replace(/^\./, '').toLowerCase())
    .filter(Boolean);
  return list.length > 0 ? Array.from(new Set(list)) : undefined;
}

const HighlightedSnippet: React.FC<{ hit: DocSearchHit }> = ({ hit }) => {
  const start = Math.max(0, Math.min(hit.matchStart, hit.snippet.length));
  const end = Math.max(start, Math.min(start + hit.matchLength, hit.snippet.length));
  return (
    <>
      {hit.snippet.slice(0, start)}
      <mark>{hit.snippet.slice(start, end)}</mark>
      {hit.snippet.slice(end)}
    </>
  );
};

/** v3.5 阶段 3：跨格式离线全文检索与安全批量替换（Dry-Run Diff + 独立副本目录） */
const DocSearchView: React.FC<DocSearchViewProps> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [paths, setPaths] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [isRegex, setIsRegex] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(true);
  const [wholeWord, setWholeWord] = useState(false);
  const [extensions, setExtensions] = useState('');
  const [maxHits, setMaxHits] = useState('50');
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState<DocSearchResult | null>(null);
  const [replacement, setReplacement] = useState('');
  const [dryRunBusy, setDryRunBusy] = useState(false);
  const [dryRun, setDryRun] = useState<DocReplaceDryRunItem[] | null>(null);
  const [copyDir, setCopyDir] = useState('');
  const [replaceBusy, setReplaceBusy] = useState(false);
  const [replaceResult, setReplaceResult] = useState<DocReplaceResult | null>(null);

  const addPaths = useCallback((incoming: string[]) => {
    if (!incoming || incoming.length === 0) return;
    setPaths(prev => Array.from(new Set([...prev, ...incoming])));
    setSearched(null);
    setDryRun(null);
    setReplaceResult(null);
  }, []);

  useEffect(() => {
    if (externalPaths && externalPaths.length > 0) addPaths(externalPaths);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPaths]);

  const buildBaseOptions = () => ({
    inputPaths: paths,
    query,
    isRegex,
    ignoreCase,
    wholeWord,
    extensions: parseExtensions(extensions),
    maxHitsPerFile: Number(maxHits) > 0 ? Number(maxHits) : undefined
  });

  const handleAddFiles = async () => {
    if (!window.electronAPI) return;
    const picked = await window.electronAPI.selectFiles();
    addPaths(picked);
  };

  const handleAddFolder = async () => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.selectFolder();
    if (dir) addPaths([dir]);
  };

  const handleSearch = async () => {
    if (!window.electronAPI || paths.length === 0 || !query.trim()) return;
    setBusy(true);
    setSearched(null);
    setReplaceResult(null);
    try {
      const result = await window.electronAPI.docSearch(buildBaseOptions());
      setSearched(result);
      if (result.cancelled) {
        toast(t('docSearchCancelled'), 'warning');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (format: 'csv' | 'md') => {
    if (!window.electronAPI || !searched) return;
    const name = format === 'csv' ? 'doc-search.csv' : 'doc-search.md';
    const outputPath = await window.electronAPI.selectSavePath(name, [format]);
    if (!outputPath) return;
    try {
      await window.electronAPI.docSearchExport(searched, format, outputPath);
      toast(t('settingsSaved'), 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const handleDryRun = async () => {
    if (!window.electronAPI || paths.length === 0 || !query.trim()) return;
    setDryRunBusy(true);
    setReplaceResult(null);
    try {
      const items = await window.electronAPI.docReplaceDryRun({
        ...buildBaseOptions(),
        replacement
      });
      setDryRun(items);
    } catch (error) {
      setDryRun(null);
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setDryRunBusy(false);
    }
  };

  const handlePickCopyDir = async () => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) setCopyDir(dir);
  };

  const handleReplace = async () => {
    if (!window.electronAPI || !copyDir || paths.length === 0 || !query.trim()) return;
    setReplaceBusy(true);
    try {
      const res = await window.electronAPI.docReplaceRun({
        ...buildBaseOptions(),
        replacement,
        outputDir: copyDir
      });
      setReplaceResult(res);
      toast(t('docSearchReplaceSummary', {
        count: res.totalReplacements,
        files: res.copiedFiles,
        dir: res.outputDir
      }), 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setReplaceBusy(false);
    }
  };

  const canSearch = paths.length > 0 && query.trim().length > 0 && !busy;
  const canReplace = paths.length > 0 && query.trim().length > 0 && Boolean(copyDir)
    && dryRun !== null && dryRun.length > 0 && !replaceBusy;
  const hitFiles = searched ? searched.files.filter(file => file.hits.length > 0) : [];

  return (
    <div className="card doc-tools-card doc-search-view">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('docSearchHint')}</p>
        <div className="doc-tools-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleAddFiles()}>
            <Upload /> {t('docSearchSelectFiles')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleAddFolder()}>
            <Folder /> {t('docSearchSelectFolder')}
          </button>
          {paths.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
              setPaths([]);
              setSearched(null);
              setDryRun(null);
              setReplaceResult(null);
            }}>
              <Trash /> {t('docSearchClearPaths')}
            </button>
          )}
          <span className="doc-tools-path">
            {paths.length > 0 ? t('docSearchPathCount', { count: paths.length }) : t('docSearchPathsEmpty')}
          </span>
        </div>
        {paths.length > 0 && (
          <div className="doc-search-paths" title={paths.join('\n')}>
            {paths.slice(0, 5).map(item => <code key={item}>{item}</code>)}
            {paths.length > 5 && <span>…</span>}
          </div>
        )}
        <div className="doc-tools-row doc-checks">
          <label className="doc-tools-label">
            {t('docSearchQuery')}
            <input
              className="input input-sm"
              style={{ width: 260 }}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('docSearchQueryPlaceholder')}
            />
          </label>
          <label className="doc-tools-label">
            <input type="checkbox" checked={isRegex} onChange={e => setIsRegex(e.target.checked)} />
            {' '}{t('docSearchRegex')}
          </label>
          <label className="doc-tools-label">
            <input type="checkbox" checked={ignoreCase} onChange={e => setIgnoreCase(e.target.checked)} />
            {' '}{t('docSearchIgnoreCase')}
          </label>
          <label className="doc-tools-label">
            <input type="checkbox" checked={wholeWord} onChange={e => setWholeWord(e.target.checked)} />
            {' '}{t('docSearchWholeWord')}
          </label>
        </div>
        <div className="doc-tools-row doc-checks">
          <label className="doc-tools-label">
            {t('docSearchExtensions')}
            <input
              className="input input-sm"
              style={{ width: 200 }}
              value={extensions}
              onChange={e => setExtensions(e.target.value)}
              placeholder="pdf,docx"
            />
          </label>
          <label className="doc-tools-label">
            {t('docSearchMaxHits')}
            <input
              className="input input-sm"
              style={{ width: 76 }}
              type="number"
              min={1}
              max={500}
              value={maxHits}
              onChange={e => setMaxHits(e.target.value)}
            />
          </label>
          <button type="button" className="btn btn-primary btn-sm" disabled={!canSearch} onClick={() => void handleSearch()}>
            <Search /> {t('docSearchRun')}
          </button>
          {searched && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('csv')}>
                <Download /> {t('docSearchExportCsv')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('md')}>
                <Download /> {t('docSearchExportMd')}
              </button>
            </>
          )}
        </div>
      </div>

      {searched && (
        <div className="doc-tools-body doc-search-results">
          <div className="doc-stats-banner">
            {t('docSearchSummary', {
              files: searched.totalFiles,
              searched: searched.searchedFiles,
              hits: searched.totalHits,
              hitFiles: searched.hitFiles
            })}
            {searched.skipped.length > 0 && (
              <> · {t('docSearchSkipped', { count: searched.skipped.length })}</>
            )}
          </div>
          {searched.truncated && (
            <div className="ocr-proofread-banner"><Alert /> {t('docSearchTruncated')}</div>
          )}
          {hitFiles.length === 0 && (
            <div className="doc-tools-intro">{t('docSearchNoResults')}</div>
          )}
          {hitFiles.map(file => (
            <div key={file.filePath} className="doc-search-file">
              <div className="doc-search-file-path" title={file.filePath}>
                <File /> {file.filePath}
              </div>
              {file.hits.map((hit, index) => (
                <div key={`${hit.location}-${index}`} className="doc-search-hit">
                  <span className="doc-search-hit-location">{hit.location}</span>
                  <span className="doc-search-hit-snippet"><HighlightedSnippet hit={hit} /></span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="doc-tools-body doc-search-replace">
        <div className="settings-title">{t('docSearchReplaceTitle')}</div>
        <div className="doc-tools-intro">{t('docSearchReplaceSafeHint')}</div>
        <div className="doc-tools-row doc-checks">
          <label className="doc-tools-label">
            {t('docSearchReplacement')}
            <input
              className="input input-sm"
              style={{ width: 280 }}
              value={replacement}
              onChange={e => setReplacement(e.target.value)}
              placeholder={t('docSearchReplacementPlaceholder')}
            />
          </label>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!canSearch || dryRunBusy}
            onClick={() => void handleDryRun()}
          >
            {t('docSearchDryRun')}
          </button>
        </div>

        {dryRun && (
          <div className="doc-search-dryrun">
            {dryRun.length === 0 && <div className="doc-tools-intro">{t('docSearchNoResults')}</div>}
            {dryRun.map(item => (
              <div key={item.filePath} className="doc-search-diff-item">
                <div className="doc-search-file-path" title={item.filePath}>
                  <File /> {item.filePath} · {item.matchCount}
                  {!item.supported && (
                    <span className="doc-search-badge">{t('docSearchUnsupported')}</span>
                  )}
                </div>
                {item.previewDiff && (
                  <pre className="doc-search-diff">{item.previewDiff}</pre>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="doc-tools-row doc-checks">
          <span className="doc-tools-label">{t('docSearchCopyDir')}</span>
          <span className="doc-tools-path" title={copyDir}>{copyDir || t('docStatsEmpty')}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handlePickCopyDir()}>
            <Folder /> {t('docSearchSelectDir')}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!canReplace}
            onClick={() => void handleReplace()}
          >
            {t('docSearchRunReplace')}
          </button>
        </div>

        {replaceResult && (
          <div className="ocr-result">
            <div className="doc-stats-banner">
              {t('docSearchReplaceSummary', {
                count: replaceResult.totalReplacements,
                files: replaceResult.copiedFiles,
                dir: replaceResult.outputDir
              })}
            </div>
            {replaceResult.unsupportedFiles.length > 0 && (
              <div className="ocr-proofread-banner">
                <Alert /> {t('docSearchReplaceUnsupported', { count: replaceResult.unsupportedFiles.length })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default DocSearchView;
