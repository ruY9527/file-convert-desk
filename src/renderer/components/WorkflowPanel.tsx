import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { ConversionWorkflow } from '../../main/workflow-store';
import type { ConversionPreset } from '../../types';
import type { PdfPipelineRecipe } from '../../main/pdf-pipeline';

/** v3.8 阶段 3：跨阶段工作流（格式转换预设 → 可选 PDF Recipe → 可选 SHA-256 存证） */
const WorkflowPanel: React.FC<{ presets: ConversionPreset[] }> = ({ presets }) => {
  const { t } = useTranslation();
  const [workflows, setWorkflows] = useState<ConversionWorkflow[]>([]);
  const [recipes, setRecipes] = useState<PdfPipelineRecipe[]>([]);
  const [name, setName] = useState('');
  const [presetId, setPresetId] = useState(presets[0]?.id || 'academic-pdf');
  const [pdfRecipeId, setPdfRecipeId] = useState('');
  const [generateSha256, setGenerateSha256] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!window.electronAPI) return;
    const [wfList, recipeList] = await Promise.all([
      window.electronAPI.workflowsList().catch(() => []),
      window.electronAPI.pdfRecipesList().catch(() => [])
    ]);
    setWorkflows(wfList);
    setRecipes(recipeList);
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const handleSave = async () => {
    if (!name.trim() || !window.electronAPI) return;
    const next = await window.electronAPI.workflowsSave({
      id: `wf-${Date.now()}`,
      name: name.trim(),
      presetId,
      pdfRecipeId: pdfRecipeId || undefined,
      generateSha256,
      updatedAt: new Date().toISOString()
    });
    setWorkflows(next);
    setName('');
    setMessage(t('workflowSaved'));
  };

  const handleRun = async (wf: ConversionWorkflow) => {
    if (!window.electronAPI) return;
    const inputPaths = await window.electronAPI.selectFiles();
    if (!inputPaths || inputPaths.length === 0) return;
    const outputDir = await window.electronAPI.selectOutputDir();
    if (!outputDir) return;
    const res = await window.electronAPI.workflowRun(wf.id, inputPaths, outputDir);
    setMessage(t('workflowRunDone', { count: res.converted.length, errors: res.errors.length }));
  };

  const handleDelete = async (id: string) => {
    if (!window.electronAPI) return;
    setWorkflows(await window.electronAPI.workflowsDelete(id));
  };

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3 style={{ marginBottom: 6 }}>{t('workflowTitle')}</h3>
      <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>{t('workflowDesc')}</p>

      <div className="tool-field-row" style={{ alignItems: 'flex-end' }}>
        <label style={{ flex: 1 }}>
          {t('workflowName')}
          <input className="input" value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label>
          {t('workflowPreset')}
          <select className="select" value={presetId} onChange={e => setPresetId(e.target.value)}>
            {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>
          {t('workflowRecipe')}
          <select className="select" value={pdfRecipeId} onChange={e => setPdfRecipeId(e.target.value)}>
            <option value="">{t('workflowNone')}</option>
            {recipes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className="checkbox-label">
          <input type="checkbox" checked={generateSha256} onChange={e => setGenerateSha256(e.target.checked)} />
          <span>SHA-256</span>
        </label>
        <button type="button" className="btn btn-primary btn-sm" disabled={!name.trim()} onClick={() => void handleSave()}>
          {t('workflowSave')}
        </button>
      </div>

      {message && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--color-primary)' }}>{message}</div>}

      {workflows.length > 0 && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {workflows.map(wf => (
            <div key={wf.id} className="tool-picker-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px' }}>
              <div>
                <strong>{wf.name}</strong>
                <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                  {wf.presetId}{wf.pdfRecipeId ? ` → ${wf.pdfRecipeId}` : ''}{wf.generateSha256 ? ' → SHA-256' : ''}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleRun(wf)}>{t('workflowRun')}</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleDelete(wf.id)}>×</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default WorkflowPanel;
