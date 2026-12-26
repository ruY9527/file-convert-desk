import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { DataDiffResult } from '../../converter/data-diff';
import type { DirTreeReport } from '../../converter/dir-tree-report';
import type { BatchSchemaValidationResult, SimpleJsonSchema } from '../../converter/schema-validator';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

/** v5.0 & v5.2：结构化数据语义 Diff、轻量 Schema 推断校验、离线静态知识库与目录树报告面板 */
const DataDiffAndSiteView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [leftFile, setLeftFile] = useState('');
  const [rightFile, setRightFile] = useState('');
  const [diffRes, setDiffRes] = useState<DataDiffResult | null>(null);
  const [dirReport, setDirReport] = useState<DirTreeReport | null>(null);
  const [schemaText, setSchemaText] = useState('');
  const [batchSchemaRes, setBatchSchemaRes] = useState<BatchSchemaValidationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  useEffect(() => {
    if (!externalPaths || externalPaths.length === 0) return;
    if (!leftFile) setLeftFile(externalPaths[0]);
    else if (!rightFile && externalPaths[0] !== leftFile) setRightFile(externalPaths[0]);
    if (externalPaths.length >= 2) {
      setLeftFile(externalPaths[0]);
      setRightFile(externalPaths[1]);
    }
  }, [externalPaths]);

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

  const handleInferSchema = async () => {
    if (!window.electronAPI) return;
    const picked = await window.electronAPI.selectFiles();
    if (!picked?.[0]) return;
    setError(null);
    try {
      const schema = await window.electronAPI.schemaInfer(picked[0]);
      setSchemaText(JSON.stringify(schema, null, 2));
      setBatchSchemaRes(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleValidateFiles = async () => {
    if (!window.electronAPI || !schemaText.trim()) return;
    const picked = await window.electronAPI.selectFiles();
    if (!picked || picked.length === 0) return;
    setError(null);
    try {
      const schema = JSON.parse(schemaText) as SimpleJsonSchema;
      setBatchSchemaRes(await window.electronAPI.schemaValidateFiles(picked, schema));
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

      <div className="tool-picker-card" style={{ marginTop: 12, padding: 10 }}>
        <div className="doc-tools-row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
          <strong style={{ fontSize: 13 }}>{t('v52SchemaSectionTitle')}</strong>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleInferSchema()}>{t('v52SchemaInferBtn')}</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!schemaText.trim()} onClick={() => void handleValidateFiles()}>{t('v52SchemaValidateBtn')}</button>
        </div>
        <textarea
          className="input"
          rows={5}
          style={{ width: '100%', fontFamily: 'monospace', fontSize: 12 }}
          value={schemaText}
          onChange={e => setSchemaText(e.target.value)}
          placeholder='{"type":"object","required":["id"],"properties":{"id":{"type":"number"}}}'
        />
        {batchSchemaRes && (
          <div style={{ marginTop: 8, fontSize: 12 }}>
            <div>{batchSchemaRes.validFiles}/{batchSchemaRes.totalFiles} valid</div>
            {batchSchemaRes.results.map(item => (
              <div key={item.filePath} style={{ marginTop: 4, color: item.valid ? 'var(--color-primary)' : 'var(--color-danger, #dc2626)' }}>
                <strong>{item.filePath.split(/[\\/]/).pop()}</strong>: {item.valid ? 'OK' : item.issues.map(i => `${i.path}: ${i.message}`).join('; ')}
              </div>
            ))}
          </div>
        )}
      </div>

      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default DataDiffAndSiteView;
