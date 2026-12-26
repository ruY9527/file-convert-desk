import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { ConversionWorkflow, WorkflowPreflightPolicy, WorkflowStep, WorkflowStepResult } from '../../main/workflow-store';
import type { ConversionPreset } from '../../types';
import type { PdfPipelineRecipe } from '../../main/pdf-pipeline';

/** v4.1 阶段 1：Workflow Studio v2 多节点管道（支持 preflight 门禁与逐步执行摘要） */
const WorkflowPanel: React.FC<{ presets: ConversionPreset[] }> = ({ presets }) => {
  const { t } = useTranslation();
  const [workflows, setWorkflows] = useState<ConversionWorkflow[]>([]);
  const [recipes, setRecipes] = useState<PdfPipelineRecipe[]>([]);
  const [name, setName] = useState('');
  const [presetId, setPresetId] = useState(presets[0]?.id || 'academic-pdf');
  const [pdfRecipeId, setPdfRecipeId] = useState('');
  const [enablePreflight, setEnablePreflight] = useState(false);
  const [preflightPolicy, setPreflightPolicy] = useState<WorkflowPreflightPolicy>('block-on-high');
  const [enablePreflightFix, setEnablePreflightFix] = useState(false);
  const [enableDeliveryPackage, setEnableDeliveryPackage] = useState(false);
  const [generateSha256, setGenerateSha256] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [lastStepResults, setLastStepResults] = useState<WorkflowStepResult[]>([]);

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
    const steps: WorkflowStep[] = [
      { id: 'step-convert', kind: 'convert', enabled: true, refId: presetId }
    ];
    if (pdfRecipeId) steps.push({ id: 'step-recipe', kind: 'pdf-recipe', enabled: true, refId: pdfRecipeId });
    if (enablePreflight) steps.push({ id: 'step-preflight', kind: 'preflight', enabled: true, preflightPolicy });
    if (enablePreflightFix) steps.push({ id: 'step-preflight-fix', kind: 'preflight-fix', enabled: true });
    if (enableDeliveryPackage) steps.push({ id: 'step-delivery', kind: 'delivery-package', enabled: true });
    if (generateSha256) steps.push({ id: 'step-sha256', kind: 'sha256', enabled: true });

    const next = await window.electronAPI.workflowsSave({
      id: `wf-${Date.now()}`,
      name: name.trim(),
      presetId,
      pdfRecipeId: pdfRecipeId || undefined,
      generateSha256,
      steps,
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
    setLastStepResults(res.stepResults || []);
    setMessage(t('workflowRunDone', { count: res.converted.length, errors: res.errors.length }));
  };

  const handleDelete = async (id: string) => {
    if (!window.electronAPI) return;
    setWorkflows(await window.electronAPI.workflowsDelete(id));
  };

  const handleExportOne = async (wf: ConversionWorkflow) => {
    if (!window.electronAPI) return;
    const safeName = wf.name.replace(/[\\/:*?"<>|]/g, '_') || wf.id;
    const out = await window.electronAPI.selectSavePath(`${safeName}.fcd-workflow.json`, ['json']);
    if (!out) return;
    try {
      await window.electronAPI.workflowExport(wf.id, out);
      setMessage(`${t('workflowExported')}：${out}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportOne = async () => {
    if (!window.electronAPI) return;
    const picked = await window.electronAPI.selectFiles();
    const target = picked?.[0];
    if (!target) return;
    try {
      await window.electronAPI.workflowImport(target);
      await refresh();
      setMessage(t('workflowImported'));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const getEffectiveSteps = (wf: ConversionWorkflow): WorkflowStep[] => {
    if (wf.steps && wf.steps.length > 0) return wf.steps;
    const list: WorkflowStep[] = [{ id: 'step-convert', kind: 'convert', enabled: true, refId: wf.presetId }];
    if (wf.pdfRecipeId) list.push({ id: 'step-recipe', kind: 'pdf-recipe', enabled: true, refId: wf.pdfRecipeId });
    if (wf.generateSha256) list.push({ id: 'step-sha256', kind: 'sha256', enabled: true });
    return list;
  };

  const updateWorkflowSteps = async (wf: ConversionWorkflow, nextSteps: WorkflowStep[]) => {
    if (!window.electronAPI) return;
    const next = await window.electronAPI.workflowsSave({
      ...wf,
      steps: nextSteps,
      updatedAt: new Date().toISOString()
    });
    setWorkflows(next);
  };

  const handleToggleStep = async (wf: ConversionWorkflow, index: number) => {
    const steps = [...getEffectiveSteps(wf)];
    steps[index] = { ...steps[index], enabled: !steps[index].enabled };
    await updateWorkflowSteps(wf, steps);
  };

  const handleMoveStep = async (wf: ConversionWorkflow, index: number, delta: -1 | 1) => {
    const steps = [...getEffectiveSteps(wf)];
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    [steps[index], steps[target]] = [steps[target], steps[index]];
    await updateWorkflowSteps(wf, steps);
  };

  const applyTemplate = (kind: 'legal' | 'dev-secrets' | 'archive') => {
    const defaultPreset = presets[0]?.id || 'academic-pdf';
    setPresetId(defaultPreset);
    setPdfRecipeId('');
    if (kind === 'legal') {
      setName(t('workflowTplLegal'));
      setEnablePreflight(true);
      setPreflightPolicy('block-on-high');
      setEnablePreflightFix(true);
      setEnableDeliveryPackage(true);
      setGenerateSha256(true);
    } else if (kind === 'dev-secrets') {
      setName(t('workflowTplDevSecrets'));
      setEnablePreflight(true);
      setPreflightPolicy('block-on-high');
      setEnablePreflightFix(false);
      setEnableDeliveryPackage(false);
      setGenerateSha256(true);
    } else {
      setName(t('workflowTplArchive'));
      setEnablePreflight(false);
      setEnablePreflightFix(false);
      setEnableDeliveryPackage(true);
      setGenerateSha256(true);
    }
    setMessage(null);
  };

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3 style={{ marginBottom: 6 }}>{t('workflowTitle')}</h3>
      <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10 }}>{t('workflowDesc')}</p>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 10, fontSize: 12 }}>
        <span style={{ color: 'var(--text-muted)' }}>{t('workflowQuickTemplates')}：</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyTemplate('legal')}>
          {t('workflowTplLegal')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyTemplate('dev-secrets')}>
          {t('workflowTplDevSecrets')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyTemplate('archive')}>
          {t('workflowTplArchive')}
        </button>
      </div>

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
          <input type="checkbox" checked={enablePreflight} onChange={e => setEnablePreflight(e.target.checked)} />
          <span>Pre-flight</span>
        </label>
        {enablePreflight && (
          <select className="select" value={preflightPolicy} onChange={e => setPreflightPolicy(e.target.value as WorkflowPreflightPolicy)}>
            <option value="block-on-high">{t('workflowPreflightBlock')}</option>
            <option value="warn-only">{t('workflowPreflightWarn')}</option>
          </select>
        )}
        <label className="checkbox-label">
          <input type="checkbox" checked={enablePreflightFix} onChange={e => setEnablePreflightFix(e.target.checked)} />
          <span>{t('workflowStepPreflightFix')}</span>
        </label>
        <label className="checkbox-label">
          <input type="checkbox" checked={enableDeliveryPackage} onChange={e => setEnableDeliveryPackage(e.target.checked)} />
          <span>{t('workflowStepDeliveryPackage')}</span>
        </label>
        <label className="checkbox-label">
          <input type="checkbox" checked={generateSha256} onChange={e => setGenerateSha256(e.target.checked)} />
          <span>SHA-256</span>
        </label>
        <button type="button" className="btn btn-primary btn-sm" disabled={!name.trim()} onClick={() => void handleSave()}>
          {t('workflowSave')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleImportOne()}>
          {t('workflowImport')}
        </button>
      </div>

      {message && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--color-primary)' }}>{message}</div>}

      {lastStepResults.length > 0 && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
          {lastStepResults.map(step => (
            <div key={step.stepId} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 8px', background: 'var(--bg-subtle, rgba(0,0,0,0.03))', borderRadius: 4 }}>
              <span><strong>{step.kind}</strong> · {step.status} — {step.summary}</span>
              <span style={{ color: 'var(--text-muted)' }}>{step.durationMs}ms</span>
            </div>
          ))}
        </div>
      )}

      {workflows.length > 0 && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {workflows.map(wf => {
            const steps = getEffectiveSteps(wf);
            return (
              <div key={wf.id} className="tool-picker-card" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <strong>{wf.name}</strong>
                    <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                      {steps.filter(s => s.enabled).map(s => s.kind === 'convert' ? (s.refId || wf.presetId) : s.kind).join(' → ')}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleRun(wf)}>{t('workflowRun')}</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExportOne(wf)}>{t('workflowExport')}</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleDelete(wf.id)}>×</button>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12 }}>
                  {steps.map((s, idx) => (
                    <span
                      key={s.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '2px 6px',
                        borderRadius: 4,
                        border: '1px solid var(--border-color, rgba(128,128,128,0.25))',
                        opacity: s.enabled ? 1 : 0.55
                      }}
                    >
                      <input type="checkbox" checked={s.enabled} onChange={() => void handleToggleStep(wf, idx)} />
                      <span>{s.kind}</span>
                      <button type="button" className="btn btn-secondary btn-sm" style={{ padding: '0 4px', fontSize: 11 }} disabled={idx === 0} onClick={() => void handleMoveStep(wf, idx, -1)}>↑</button>
                      <button type="button" className="btn btn-secondary btn-sm" style={{ padding: '0 4px', fontSize: 11 }} disabled={idx === steps.length - 1} onClick={() => void handleMoveStep(wf, idx, 1)}>↓</button>
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default WorkflowPanel;
