import React, { useCallback, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import type { DocStatsSummary } from '../../converter/doc-stats';
import { Copy, Download, File, Trash, Upload } from './Icons';
interface DocStatsViewProps {
  /** 由全局拖拽进入时传入的路径 */
  externalPaths?: string[];
}

const DocStatsView: React.FC<DocStatsViewProps> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [summary, setSummary] = useState<DocStatsSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [paths, setPaths] = useState<string[]>([]);

  const analyze = useCallback(async (filePaths: string[]) => {
    if (!window.electronAPI || filePaths.length === 0) return;
    setBusy(true);
    try {
      const result = await window.electronAPI.docStatsAnalyze(filePaths);
      setSummary(result);
      setPaths(filePaths);
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  }, [toast]);

  React.useEffect(() => {
    if (externalPaths && externalPaths.length > 0) void analyze(externalPaths);
  }, [externalPaths, analyze]);

  const handleSelect = async () => {
    if (!window.electronAPI) return;
    const selected = await window.electronAPI.selectFiles();
    if (selected.length > 0) await analyze(selected);
  };

  const handleExport = async (format: 'csv' | 'md') => {
    if (!window.electronAPI || paths.length === 0) return;
    const name = format === 'csv' ? 'word-stats.csv' : 'word-stats.md';
    const outputPath = await window.electronAPI.selectSavePath(name, [format]);
    if (!outputPath) return;
    try {
      await window.electronAPI.docStatsExport(paths, format, outputPath);
      toast(t('settingsSaved'), 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const handleCopy = async () => {
    if (!summary) return;
    const lines = [
      [t('docStatsColFile'), t('docStatsColCjk'), t('docStatsColEnglish'), t('docStatsColTotal'), t('docStatsColParagraphs'), t('docStatsColMinutes')].join('\t'),
      ...summary.items.map(item => [
        item.fileName, item.stats.cjkChars, item.stats.englishWords, item.stats.totalWordCount,
        item.stats.paragraphs, item.stats.estimatedMinutes
      ].join('\t'))
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast(t('docStatsCopied'), 'success');
    } catch {
      toast(t('errNotFound'), 'error');
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('docStatsIntro')}</p>
        <div className="doc-tools-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void handleSelect()}>
            <Upload /> {t('docStatsSelect')}
          </button>
          {summary && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCopy()}><Copy /> {t('docStatsCopy')}</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('csv')}><Download /> {t('docStatsExportCsv')}</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport('md')}><Download /> {t('docStatsExportMd')}</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSummary(null); setPaths([]); }}><Trash /> {t('clearQueue')}</button>
            </>
          )}
        </div>
      </div>

      {!summary ? (
        <div className="doc-tools-empty"><File size={32} /><span>{t('docStatsEmpty')}</span></div>
      ) : (
        <>
          <div className="doc-stats-banner">
            {t('docStatsSummary', {
              count: summary.succeeded,
              words: summary.totals.totalWordCount,
              minutes: summary.totals.estimatedMinutes
            })}
          </div>
          <div className="doc-table-wrap">
            <table className="doc-table">
              <thead>
                <tr>
                  <th>{t('docStatsColFile')}</th>
                  <th className="num">{t('docStatsColCjk')}</th>
                  <th className="num">{t('docStatsColEnglish')}</th>
                  <th className="num">{t('docStatsColTotal')}</th>
                  <th className="num">{t('docStatsColChars')}</th>
                  <th className="num">{t('docStatsColParagraphs')}</th>
                  <th className="num">{t('docStatsColMinutes')}</th>
                  <th>{t('docStatsColNote')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.items.map(item => (
                  <tr key={item.filePath}>
                    <td className="doc-table-file" title={item.filePath}>{item.fileName}</td>
                    <td className="num">{item.stats.cjkChars}</td>
                    <td className="num">{item.stats.englishWords}</td>
                    <td className="num">{item.stats.totalWordCount}</td>
                    <td className="num">{item.stats.totalCharsNoSpace}</td>
                    <td className="num">{item.stats.paragraphs}</td>
                    <td className="num">{item.stats.estimatedMinutes}</td>
                    <td className="doc-table-note">{item.error || (item.truncated ? t('noticeTruncated') : '')}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>{t('docStatsTotal')}</td>
                  <td className="num">{summary.totals.cjkChars}</td>
                  <td className="num">{summary.totals.englishWords}</td>
                  <td className="num">{summary.totals.totalWordCount}</td>
                  <td className="num">{summary.totals.totalCharsNoSpace}</td>
                  <td className="num">{summary.totals.paragraphs}</td>
                  <td className="num">{summary.totals.estimatedMinutes}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

export default DocStatsView;
