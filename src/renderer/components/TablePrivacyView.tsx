import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { ColumnMaskStrategy, TableProfileResult } from '../../converter/table-privacy';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

/** v5.0：表格字段画像与列级匿名化脱敏面板 */
const TablePrivacyView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [inputPath, setInputPath] = useState(() => externalPaths?.[0] || '');
  useEffect(() => {
    if (externalPaths?.[0]) setInputPath(externalPaths[0]);
  }, [externalPaths]);
  const [profile, setProfile] = useState<TableProfileResult | null>(null);
  const [rules, setRules] = useState<Record<string, ColumnMaskStrategy>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pickAndProfile = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const file = picked?.[0];
    if (!file || !window.electronAPI) return;
    setInputPath(file);
    setBusy(true);
    setError(null);
    setRules({});
    try {
      setProfile(await window.electronAPI.tablePrivacyProfile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyMask = async () => {
    if (!inputPath || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath('table-masked.csv', ['csv', 'xlsx', 'json']);
    if (!out) return;
    setBusy(true);
    setError(null);
    try {
      const res = await window.electronAPI.tablePrivacyMask({ inputPath, outputPath: out, rules });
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
        <p className="doc-tools-intro">{t('v5TablePrivacyIntro')}</p>
        <div className="doc-tools-row">
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void pickAndProfile()}>{t('pdfSelectFiles')}</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !profile} onClick={() => void handleApplyMask()}>{t('v5GenerateBtn')}</button>
        </div>
      </div>
      {profile && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
          {profile.columns.map(col => (
            <div key={col.name} className="tool-picker-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px' }}>
              <span><strong>{col.name}</strong> ({col.inferredType} · null {Math.round(col.nullRate * 100)}% · uniq {col.uniqueCount})</span>
              <select
                className="select"
                value={rules[col.name] || ''}
                onChange={e => {
                  const val = e.target.value as ColumnMaskStrategy | '';
                  setRules(prev => {
                    const next = { ...prev };
                    if (!val) delete next[col.name];
                    else next[col.name] = val;
                    return next;
                  });
                }}
              >
                <option value="">—</option>
                <option value="phone">phone</option>
                <option value="email">email</option>
                <option value="mask">mask</option>
                <option value="sha256">sha256</option>
                <option value="clear">clear</option>
                <option value="drop">drop</option>
              </select>
            </div>
          ))}
        </div>
      )}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default TablePrivacyView;
