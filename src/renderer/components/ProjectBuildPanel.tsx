import React, { useCallback, useEffect, useState } from 'react';
import type { ConversionPreset } from '../../types';
import type { ConversionProject, ProjectBuildSummary } from '../../main/project-store';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { Plus, Folder, Trash, Refresh, Download, Upload, Convert } from './Icons';

interface ProjectBuildPanelProps {
  presets: ConversionPreset[];
}

/** v3.0 阶段 2：项目级一键构建面板（自动化页首要分区，不膨胀侧栏导航） */
const ProjectBuildPanel: React.FC<ProjectBuildPanelProps> = ({ presets }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [projects, setProjects] = useState<ConversionProject[]>([]);
  const [editing, setEditing] = useState<ConversionProject | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastSummary, setLastSummary] = useState<{ id: string; summary: ProjectBuildSummary } | null>(null);

  const refresh = useCallback(async () => {
    if (!window.electronAPI) return;
    setProjects(await window.electronAPI.projectList());
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const pickSource = async () => {
    if (!window.electronAPI || !editing) return;
    const dir = await window.electronAPI.selectFolder();
    if (dir && !editing.sources.includes(dir)) {
      setEditing({ ...editing, sources: [...editing.sources, dir] });
    }
  };

  const pickOutputDir = async () => {
    if (!window.electronAPI || !editing) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) setEditing({ ...editing, outputDir: dir });
  };

  const saveEditing = async () => {
    if (!window.electronAPI || !editing || busy) return;
    if (!editing.name.trim() || editing.sources.length === 0 || !editing.outputDir.trim()) {
      toast(t('projectInvalid'), 'warning');
      return;
    }
    setBusy(true);
    try {
      const next = await window.electronAPI.projectSave(editing);
      setProjects(next);
      setEditing(null);
    } finally {
      setBusy(false);
    }
  };

  const removeProject = async (id: string) => {
    if (!window.electronAPI || busy) return;
    setBusy(true);
    try {
      setProjects(await window.electronAPI.projectDelete(id));
    } finally {
      setBusy(false);
    }
  };

  const runBuild = async (id: string, forceFullRerun: boolean) => {
    if (!window.electronAPI || busy) return;
    setBusy(true);
    try {
      const { summary, project } = await window.electronAPI.projectBuild(id, forceFullRerun);
      setLastSummary({ id, summary });
      setProjects(prev => prev.map(p => p.id === project.id ? project : p));
      toast(t('projectBuildDone', {
        converted: summary.converted, skipped: summary.skipped, failed: summary.failed
      }), summary.failed > 0 ? 'warning' : 'info');
    } finally {
      setBusy(false);
    }
  };

  const exportProject = async (id: string) => {
    if (!window.electronAPI) return;
    const file = await window.electronAPI.projectExport(id);
    if (file) toast(file, 'info');
  };

  const importProject = async () => {
    if (!window.electronAPI) return;
    const next = await window.electronAPI.projectImport();
    if (next) {
      setProjects(next);
      toast(t('projectNew'), 'info');
    }
  };

  return (
    <div className="project-panel">
      <div className="section-head">
        <div>
          <div className="section-title">{t('projectTitle')}</div>
          <div className="section-subtitle">{t('projectSubtitle')}</div>
        </div>
        <div className="section-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void importProject()}>
            <Upload /> {t('projectImport')}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setEditing({
              id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: '',
              sources: [],
              outputDir: '',
              presetId: presets[0]?.id || 'academic-pdf',
              incremental: true,
              fileFingerprints: {}
            })}
          ><Plus /> {t('projectNew')}</button>
        </div>
      </div>

      {editing && (
        <div className="card project-editor">
          <div className="field-row">
            <label className="field-label">{t('projectName')}</label>
            <input
              className="input"
              value={editing.name}
              onChange={e => setEditing({ ...editing, name: e.target.value })}
              placeholder={t('projectName')}
            />
          </div>
          <div className="field-row">
            <label className="field-label">{t('projectSources')}</label>
            <div className="project-sources">
              {editing.sources.map(src => (
                <div key={src} className="project-source-item">
                  <span title={src}>{src}</span>
                  <button type="button" className="icon-btn" onClick={() =>
                    setEditing({ ...editing, sources: editing.sources.filter(s => s !== src) })}>
                    <Trash />
                  </button>
                </div>
              ))}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickSource()}>
                <Folder /> {t('addFolder')}
              </button>
            </div>
          </div>
          <div className="field-row">
            <label className="field-label">{t('projectOutputDir')}</label>
            <div className="project-output-row">
              <input className="input" readOnly value={editing.outputDir} placeholder={t('projectOutputDir')} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickOutputDir()}>
                <Folder /> {t('dialogSelectOutputDir')}
              </button>
            </div>
          </div>
          <div className="field-row">
            <label className="field-label">{t('projectPreset')}</label>
            <select
              className="select"
              value={editing.presetId}
              onChange={e => setEditing({ ...editing, presetId: e.target.value })}
            >
              {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="field-row">
            <label className="field-label">
              <input
                type="checkbox"
                checked={editing.incremental}
                onChange={e => setEditing({ ...editing, incremental: e.target.checked })}
              /> {t('projectIncremental')}
            </label>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
              {t('previewClose')}
            </button>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void saveEditing()}>
              {t('projectSave')}
            </button>
          </div>
        </div>
      )}

      {projects.length === 0 ? (
        <div className="empty-hint">{t('projectEmpty')}</div>
      ) : (
        <div className="project-list">
          {projects.map(project => (
            <div key={project.id} className="project-item">
              <div className="project-item-main">
                <div className="project-item-title">{project.name}</div>
                <div className="project-item-meta">
                  <span>{t('projectFingerprints', { count: Object.keys(project.fileFingerprints).length })}</span>
                  <span>·</span>
                  <span>{project.lastBuiltAt ? `${t('projectLastBuilt')}: ${new Date(project.lastBuiltAt).toLocaleString()}` : t('projectNeverBuilt')}</span>
                </div>
                <div className="project-item-paths" title={project.sources.join('\n')}>
                  {project.sources.join(' · ')} → {project.outputDir}
                </div>
                {lastSummary?.id === project.id && (
                  <div className="project-item-summary">
                    {t('projectSummary', {
                      converted: lastSummary.summary.converted,
                      skipped: lastSummary.summary.skipped,
                      failed: lastSummary.summary.failed
                    })}
                  </div>
                )}
              </div>
              <div className="project-item-actions">
                <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                  onClick={() => void runBuild(project.id, false)}><Convert /> {t('projectBuildNow')}</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
                  onClick={() => void runBuild(project.id, true)}><Refresh /> {t('projectForceRebuild')}</button>
                <button type="button" className="icon-btn" title={t('projectExport')}
                  onClick={() => void exportProject(project.id)}><Download /></button>
                <button type="button" className="icon-btn" title={t('projectDelete')}
                  onClick={() => void removeProject(project.id)}><Trash /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ProjectBuildPanel;
