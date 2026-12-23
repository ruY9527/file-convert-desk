import React, { useCallback, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import type { DocSplitMode, MergeOptions } from '../../converter/doc-split-merge';
import { ArrowDown, ArrowUp, File, Folder, Trash, Upload } from './Icons';

interface DocSplitMergeViewProps {
  /** 由全局拖拽进入时传入的路径 */
  externalPaths?: string[];
}

const DocSplitMergeView: React.FC<DocSplitMergeViewProps> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [tab, setTab] = useState<'split' | 'merge'>('split');

  // 拆分状态
  const [splitFile, setSplitFile] = useState<string>('');
  const [mode, setMode] = useState<DocSplitMode>({ kind: 'heading', level: 1 });
  const [budget, setBudget] = useState<number>(3000);
  const [splitBusy, setSplitBusy] = useState(false);

  // 合并状态
  const [mergeFiles, setMergeFiles] = useState<string[]>([]);
  const [mergeOptions, setMergeOptions] = useState<MergeOptions>({
    separator: 'hr', filenameAsHeading: true, generateToc: true
  });
  const [mergeBusy, setMergeBusy] = useState(false);

  const handleSplitPaths = useCallback((paths: string[]) => {
    if (paths.length > 0) setSplitFile(paths[0]);
  }, []);

  const handleMergePaths = useCallback((paths: string[]) => {
    if (paths.length > 0) setMergeFiles(prev => [...prev, ...paths]);
  }, []);

  React.useEffect(() => {
    if (externalPaths && externalPaths.length > 0) {
      if (tab === 'split') handleSplitPaths(externalPaths);
      else handleMergePaths(externalPaths);
    }
  }, [externalPaths, tab, handleSplitPaths, handleMergePaths]);

  const handleSelectSplit = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    handleSplitPaths(files);
  };

  const handleSplit = async () => {
    if (!window.electronAPI || !splitFile) return;
    const outputDir = await window.electronAPI.selectOutputDir();
    if (!outputDir) return;
    setSplitBusy(true);
    try {
      const effectiveMode: DocSplitMode = mode.kind === 'heading'
        ? mode
        : { kind: mode.kind, [mode.kind === 'chars' ? 'maxChars' : 'maxParagraphs']: budget } as DocSplitMode;
      const outputs = await window.electronAPI.docSplit(splitFile, outputDir, effectiveMode);
      toast(t('docSplitDone', { count: outputs.length }), 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setSplitBusy(false);
    }
  };

  const handleSelectMerge = async () => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.selectFiles();
    handleMergePaths(files);
  };

  const moveMerge = (index: number, delta: number) => {
    const next = [...mergeFiles];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setMergeFiles(next);
  };

  const handleMerge = async () => {
    if (!window.electronAPI || mergeFiles.length < 2) return;
    const outputPath = await window.electronAPI.selectSavePath('merged.md', ['md', 'txt', 'html']);
    if (!outputPath) return;
    setMergeBusy(true);
    try {
      const result = await window.electronAPI.docMerge(mergeFiles, outputPath, mergeOptions);
      toast(t('docMergeDone', { path: result }), 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setMergeBusy(false);
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="tabs" role="tablist">
        <div role="tab" aria-selected={tab === 'split'} className={`tab ${tab === 'split' ? 'active' : ''}`} onClick={() => setTab('split')}>
          {t('docSplitTitle')}
        </div>
        <div role="tab" aria-selected={tab === 'merge'} className={`tab ${tab === 'merge' ? 'active' : ''}`} onClick={() => setTab('merge')}>
          {t('docMergeTitle')}
        </div>
      </div>

      {tab === 'split' ? (
        <div className="doc-tools-pane">
          <div className="doc-tools-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSelectSplit()}>
              <Upload /> {t('docSplitSelectFile')}
            </button>
            <span className="doc-tools-path" title={splitFile}>{splitFile || t('docStatsEmpty')}</span>
          </div>
          <div className="doc-tools-field">
            <label className="doc-tools-label">{t('docSplitMode')}</label>
            <div className="segment-group">
              <button type="button" className={`segment-btn ${mode.kind === 'heading' ? 'active' : ''}`} onClick={() => setMode({ kind: 'heading', level: 1 })}>{t('docSplitHeading')}</button>
              <button type="button" className={`segment-btn ${mode.kind === 'chars' ? 'active' : ''}`} onClick={() => setMode({ kind: 'chars', maxChars: budget })}>{t('docSplitChars')}</button>
              <button type="button" className={`segment-btn ${mode.kind === 'paragraphs' ? 'active' : ''}`} onClick={() => setMode({ kind: 'paragraphs', maxParagraphs: budget })}>{t('docSplitParagraphs')}</button>
            </div>
          </div>
          {mode.kind === 'heading' ? (
            <div className="doc-tools-field">
              <div className="segment-group">
                <button type="button" className={`segment-btn ${mode.level === 1 ? 'active' : ''}`} onClick={() => setMode({ kind: 'heading', level: 1 })}>{t('docSplitLevel1')}</button>
                <button type="button" className={`segment-btn ${mode.level === 2 ? 'active' : ''}`} onClick={() => setMode({ kind: 'heading', level: 2 })}>{t('docSplitLevel2')}</button>
              </div>
            </div>
          ) : (
            <div className="doc-tools-field">
              <label className="doc-tools-label">{mode.kind === 'chars' ? t('docSplitMaxChars') : t('docSplitMaxParagraphs')}</label>
              <input type="number" className="input input-sm" min={mode.kind === 'chars' ? 200 : 1} value={budget}
                onChange={e => setBudget(Math.max(1, Number(e.target.value) || 1))} style={{ width: '140px' }} />
            </div>
          )}
          <div className="doc-tools-row">
            <button type="button" className="btn btn-primary btn-sm" disabled={!splitFile || splitBusy} onClick={() => void handleSplit()}>
              <Folder /> {t('docSplitRun')}
            </button>
          </div>
        </div>
      ) : (
        <div className="doc-tools-pane">
          <div className="doc-tools-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSelectMerge()}>
              <Upload /> {t('docMergeAddFiles')}
            </button>
            <span className="doc-tools-hint">{t('docMergeOrder')}</span>
          </div>
          {mergeFiles.length === 0 ? (
            <div className="doc-tools-empty"><File size={28} /><span>{t('docStatsEmpty')}</span></div>
          ) : (
            <ul className="doc-order-list">
              {mergeFiles.map((file, index) => (
                <li key={`${file}:${index}`}>
                  <span className="doc-order-num">{index + 1}</span>
                  <span className="doc-order-name" title={file}>{file.split(/[\\/]/).pop()}</span>
                  <button type="button" className="icon-btn" title={t('docMergeMoveUp')} disabled={index === 0} onClick={() => moveMerge(index, -1)}><ArrowUp /></button>
                  <button type="button" className="icon-btn" title={t('docMergeMoveDown')} disabled={index === mergeFiles.length - 1} onClick={() => moveMerge(index, 1)}><ArrowDown /></button>
                  <button type="button" className="icon-btn" title={t('docMergeRemove')} onClick={() => setMergeFiles(prev => prev.filter((_, i) => i !== index))}><Trash /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="doc-tools-field">
            <label className="doc-tools-label">{t('docMergeSeparator')}</label>
            <div className="segment-group">
              {(['none', 'hr', 'pagebreak'] as const).map(sep => (
                <button key={sep} type="button" className={`segment-btn ${mergeOptions.separator === sep ? 'active' : ''}`}
                  onClick={() => setMergeOptions(prev => ({ ...prev, separator: sep }))}>
                  {sep === 'none' ? t('docMergeSepNone') : sep === 'hr' ? t('docMergeSepHr') : t('docMergeSepPagebreak')}
                </button>
              ))}
            </div>
          </div>
          <div className="doc-tools-field doc-checks">
            <label className="doc-check"><input type="checkbox" checked={mergeOptions.filenameAsHeading === true}
              onChange={e => setMergeOptions(prev => ({ ...prev, filenameAsHeading: e.target.checked }))} /> {t('docMergeFilenameHeading')}</label>
            <label className="doc-check"><input type="checkbox" checked={mergeOptions.generateToc === true}
              onChange={e => setMergeOptions(prev => ({ ...prev, generateToc: e.target.checked }))} /> {t('docMergeGenerateToc')}</label>
          </div>
          <div className="doc-tools-row">
            <button type="button" className="btn btn-primary btn-sm" disabled={mergeFiles.length < 2 || mergeBusy} onClick={() => void handleMerge()}>
              <Folder /> {t('docMergeRun')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DocSplitMergeView;
