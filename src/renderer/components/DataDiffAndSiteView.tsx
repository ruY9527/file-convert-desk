import React, { useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { DataDiffResult } from '../../converter/data-diff';
import type { DirTreeReport } from '../../converter/dir-tree-report';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

/** v5.0：结构化数据语义 Diff、离线静态知识库与目录树报告面板 */
const DataDiffAndSiteView: React.FC<{ externalPaths?: string[] }> = () => {
  const { t } = useTranslation();
  const [leftFile, setLeftFile] = useState('');
  const [rightFile, setRightFile] = useState('');
  const [diffRes, setDiffRes] = useState<DataDiffResult | null>(null);
  const [dirReport, setDirReport] = useState<DirTreeReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pick = async (setter: (p: string) => void) => {
    const picked = await window.electronAPI?.selectFiles();
    if (picked?.[0]) setter(picked[0]);
  };

  const handleDataDiff = async () => {
    if (!leftFile || !rightFile || !window.electronAPI) return;
    setError(null);
    try {
      setDiffRes(await window.electronAPI.dataDiff(leftFile, rightFile));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBuildSite = async () => {
    const picked = await window.electronAPI?.selectFiles();
    if (!picked || picked.length === 0 || !window.electronAPI) return;
    const outZip = await window.electronAPI.selectSavePath('offline-kb.zip', ['zip']);
    if (!outZip) return;
    setError(null);
    try {
      const res = await window.electronAPI.staticSiteBuild({ inputPaths: picked, outputZipPath: outZip });
      setOutputs([res.outputZipPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDirReport = async () => {
    const dir = await window.electronAPI?.selectOutputDir();
    if (!dir || !window.electronAPI) return;
    setError(null);
    try {
      setDirReport(await window.electronAPI.dirTreeReport(dir));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('v5DataSiteIntro')}</p>
        <div className="doc-tools-row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pick(setLeftFile)}>A</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pick(setRightFile)}>B</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!leftFile || !rightFile} onClick={() => void handleDataDiff()}>Data Diff</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleBuildSite()}>{t('v5BuildSite')}</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleDirReport()}>{t('v5DirReport')}</button>
        </div>
      </div>
      {diffRes && (
        <div className="tool-picker-card" style={{ marginTop: 10, padding: 10, fontSize: 12 }}>
          +{diffRes.addedCount} / -{diffRes.removedCount} / ~{diffRes.changedCount}
        </div>
      )}
      {dirReport && (
        <pre className="tool-picker-card" style={{ marginTop: 10, padding: 10, fontSize: 11, maxHeight: 220, overflow: 'auto' }}>
          {dirReport.asciiTree}
        </pre>
      )}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default DataDiffAndSiteView;
