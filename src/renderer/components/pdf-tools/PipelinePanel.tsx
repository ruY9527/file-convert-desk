import React from 'react';
import type { PdfPipelineStep, PdfPipelineStepType } from '../../../main/pdf-pipeline';
import { Plus, ChevronUp, ChevronDown, Trash } from '../Icons';
import ToolPanelShell from './ToolPanelShell';
import ToolFileList from './ToolFileList';
import { PdfToolContext } from './types';

const STEP_LABEL_KEYS: Record<PdfPipelineStepType, Parameters<PdfToolContext['t']>[0]> = {
  merge: 'recipeStepMerge',
  'remove-blank-pages': 'recipeStepRemoveBlankPages',
  compress: 'recipeStepCompress',
  'page-numbers': 'recipeStepPageNumbers',
  watermark: 'recipeStepWatermark',
  'strip-metadata': 'recipeStepStripMetadata',
  'normalize-page-size': 'recipeStepNormalizePageSize',
  encrypt: 'recipeStepEncrypt'
};

/** v3.4 阶段 2：可勾选、可排序、可保存/复用的 PDF 流水线 Recipe 编排器 */
const PipelinePanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const {
    t, busy, pickPdfs, mergeFiles, setMergeFiles,
    recipes, recipeSteps, setRecipeSteps, recipeName, setRecipeName,
    recipePassword, setRecipePassword, saveRecipe, loadRecipe, deleteRecipe, runRecipe
  } = ctx;
  const addFiles = async () => {
    const picked = await pickPdfs(true);
    if (picked.length > 0) setMergeFiles(prev => [...prev, ...picked]);
  };
  const toggleStep = (index: number) => setRecipeSteps(prev =>
    prev.map((step, i) => i === index ? { ...step, enabled: !step.enabled } : step));
  const moveStep = (index: number, delta: number) => setRecipeSteps(prev => {
    const next = [...prev];
    const target = index + delta;
    if (target < 0 || target >= next.length) return prev;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  const updateParam = (index: number, key: string, value: unknown) => setRecipeSteps(prev =>
    prev.map((step, i) => i === index
      ? { ...step, params: { ...(step.params || {}), [key]: value } }
      : step));
  const hasEncrypt = recipeSteps.some(s => s.enabled && s.type === 'encrypt');
  const hasWatermark = recipeSteps.some(s => s.enabled && s.type === 'watermark');
  const isMerge = recipeSteps.some(s => s.enabled && s.type === 'merge');

  return (
    <ToolPanelShell
      title={t('recipeTitle')}
      desc={t('toolDescPipeline')}
      status={t('toolSelectedCount', { count: mergeFiles.length })}
      actions={(
        <>
          <button type="button" className="btn btn-secondary" disabled={busy || !recipeName.trim()} onClick={() => void saveRecipe()}>
            {t('recipeSave')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || mergeFiles.length === 0 || (isMerge && mergeFiles.length < 2) || !recipeSteps.some(s => s.enabled)
              || (hasEncrypt && !recipePassword.trim())}
            onClick={() => void runRecipe()}
          >
            {t('recipeRun')}
          </button>
        </>
      )}
    >
      <div className="tool-picker-card">
        <div className="tool-picker-actions" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void addFiles()}>
            <Plus /> {t('pdfSelectFiles')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMergeFiles([])}>
            {t('toolClear')}
          </button>
        </div>
        {mergeFiles.length > 0 && (
          <ToolFileList
            t={t}
            files={mergeFiles}
            onRemove={index => setMergeFiles(prev => prev.filter((_, i) => i !== index))}
          />
        )}
      </div>

      <div className="tool-field-row">
        <label style={{ flex: 1, minWidth: '200px' }}>
          {t('recipeName')}
          <input className="input" type="text" value={recipeName} onChange={e => setRecipeName(e.target.value)} />
        </label>
        {hasEncrypt && (
          <label style={{ flex: 1, minWidth: '200px' }}>
            {t('pdfEncryptPassword')}
            <input className="input" type="password" value={recipePassword} onChange={e => setRecipePassword(e.target.value)}
              placeholder={t('recipePasswordPrompt')} />
          </label>
        )}
      </div>

      <div className="recipe-steps">
        {recipeSteps.map((step: PdfPipelineStep, index) => (
          <div key={step.type} className={`recipe-step ${step.enabled ? 'enabled' : ''}`}>
            <label className="inline-field">
              <input type="checkbox" checked={step.enabled} onChange={() => toggleStep(index)} />
              {t(STEP_LABEL_KEYS[step.type])}
            </label>
            <div className="recipe-step-actions">
              {step.type === 'compress' && step.enabled && (
                <select className="select select-sm" value={String(step.params?.preset || 'balanced')}
                  onChange={e => updateParam(index, 'preset', e.target.value)}>
                  <option value="light">{t('pdfCompressLight')}</option>
                  <option value="balanced">{t('pdfCompressBalanced')}</option>
                  <option value="extreme">{t('pdfCompressExtreme')}</option>
                </select>
              )}
              {step.type === 'watermark' && step.enabled && (
                <input className="input input-sm" type="text" value={String(step.params?.text || '')}
                  placeholder={t('pdfWatermarkText')}
                  onChange={e => updateParam(index, 'text', e.target.value)} />
              )}
              {step.type === 'page-numbers' && step.enabled && (
                <select className="select select-sm" value={String(step.params?.format || '1')}
                  onChange={e => updateParam(index, 'format', e.target.value)}>
                  <option value="1">1</option>
                  <option value="1 / N">1 / N</option>
                  <option value="Page 1">Page 1</option>
                </select>
              )}
              {step.type === 'normalize-page-size' && step.enabled && (
                <>
                  <select className="select select-sm" value={String(step.params?.targetSize || 'A4')}
                    onChange={e => updateParam(index, 'targetSize', e.target.value)}>
                    {(['A4', 'Letter', 'A3', 'B5'] as const).map(size => (
                      <option key={size} value={size}>{size}</option>
                    ))}
                  </select>
                  <label className="inline-field">
                    <input type="checkbox" checked={step.params?.autoOrientation === true}
                      onChange={e => updateParam(index, 'autoOrientation', e.target.checked)} />
                    {t('pdfNormalizeAutoOrientation')}
                  </label>
                </>
              )}
              <button type="button" className="btn btn-secondary btn-sm" disabled={index === 0}
                onClick={() => moveStep(index, -1)} aria-label={t('pdfMoveUp')}><ChevronUp /></button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={index === recipeSteps.length - 1}
                onClick={() => moveStep(index, 1)} aria-label={t('pdfMoveDown')}><ChevronDown /></button>
            </div>
          </div>
        ))}
      </div>
      {hasWatermark && !String(recipeSteps.find(s => s.type === 'watermark')?.params?.text || '').trim() && (
        <div className="tool-panel-desc">{t('pdfWatermarkText')}</div>
      )}

      <div className="recipe-list">
        <div className="settings-title">{t('recipeTitle')}</div>
        {recipes.length === 0 ? (
          <div className="empty-hint">{t('recipeEmpty')}</div>
        ) : (
          recipes.map(recipe => (
            <div key={recipe.id} className="recipe-row">
              <span className="recipe-row-name">{recipe.name}</span>
              <span className="recipe-row-count">{recipe.steps.filter(s => s.enabled).length} steps</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadRecipe(recipe.id)}>
                {t('recipeLoad')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void deleteRecipe(recipe.id)}>
                <Trash />
              </button>
            </div>
          ))
        )}
      </div>
    </ToolPanelShell>
  );
};

export default PipelinePanel;
