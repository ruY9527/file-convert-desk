import React from 'react';
import type { ConversionPreset, FileFormat, FileInfo, HistoryEntry } from '../../types';
import FileDropZone from './FileDropZone';
import FileList, { type FileDuplicateBadge } from './FileList';
import ConversionSettings from './ConversionSettings';
import ConversionProgress from './ConversionProgress';
import ConversionResult from './ConversionResult';
import BatchResultList from './BatchResultList';
import HomeQuickPanel from './HomeQuickPanel';
import SystemIntegrationPanel from './SystemIntegrationPanel';
import WatchFolderPanel from './WatchFolderPanel';
import ScheduledTasksPanel from './ScheduledTasksPanel';
import ProjectBuildPanel from './ProjectBuildPanel';
import WorkflowPanel from './WorkflowPanel';
import PluginsPanel from './PluginsPanel';
import LocalApiPanel from './LocalApiPanel';
import McpPanel from './McpPanel';
import HookSettingsPanel from './HookSettingsPanel';
import type { NavKey } from './Sidebar';
import type { SettingsTabKey } from './command-registry';
import type { SubTab } from './pdf-tools/types';
import type { DocToolsTab } from './DocToolsView';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { ACCEPT_EXTENSIONS, FORMAT_NAMES } from '../utils/file';

// 非首屏重型页面按需懒加载，缩短冷启动首屏脚本解析时间
const PdfToolboxView = React.lazy(() => import('./PdfToolboxView'));
const DocToolsView = React.lazy(() => import('./DocToolsView'));
const HistoryView = React.lazy(() => import('./HistoryView'));

export interface PreviewRequest {
  filePath: string;
  fileName: string;
  comparePath?: string;
  proofreadLines?: number[];
}

type Conversion = ReturnType<typeof import('../hooks/useConversion').useConversion>;

export interface MainContentProps {
  conversion: Conversion;
  activeNav: NavKey;
  setActiveNav: (nav: NavKey) => void;
  settingsTab: SettingsTabKey;
  setSettingsTab: (tab: SettingsTabKey) => void;
  pdfSubTab: SubTab;
  setPdfSubTab: (tab: SubTab) => void;
  docToolsTab: DocToolsTab;
  setDocToolsTab: (tab: DocToolsTab) => void;
  recipeToLoad?: string;
  onRecipeLoaded: () => void;
  fileBadges: Record<string, FileDuplicateBadge>;
  isElectron: boolean;
  settingsProps: React.ComponentProps<typeof ConversionSettings>;
  handlePresetQuickPick: (preset: ConversionPreset) => Promise<void>;
  handleHistoryOpen: (entry: HistoryEntry) => void;
  onPreviewRequest: (request: PreviewRequest | null) => void;
  onOpenZip: () => void;
  onZipDrop: (zipPath: string) => void;
  onOpenUrl: () => void;
  handleClipboardPaste: () => void | Promise<void>;
  handleResetWithZip: () => void;
  openTaskCenter: () => void;
  /** v3.7 阶段 3：跨工具「继续处理」一次性预填路径（消费即清空） */
  pendingInput?: { path: string; role?: 'left' | 'right' } | null;
  onConsumePendingInput: () => void;
}

/**
 * v3.5 阶段 4：主内容区各页面分发（转换 / PDF 工具箱 / 文档工具 / 历史 / 自动化 / 设置）。
 * 由 App.tsx 抽离，纯结构拆分，状态与行为保持不变。
 */
const MainContent: React.FC<MainContentProps> = ({
  conversion, activeNav, setActiveNav, settingsTab, setSettingsTab, pdfSubTab, setPdfSubTab,
  docToolsTab, setDocToolsTab, recipeToLoad, onRecipeLoaded, fileBadges, isElectron,
  settingsProps, handlePresetQuickPick, handleHistoryOpen, onPreviewRequest, onOpenZip,
  onZipDrop, onOpenUrl, handleClipboardPaste, handleResetWithZip, openTaskCenter,
  pendingInput, onConsumePendingInput
}) => {
  // 预填路径引用保持稳定，避免目标面板重复消费
  const pendingPaths = React.useMemo(
    () => (pendingInput?.path ? [pendingInput.path] : undefined),
    [pendingInput?.path]
  );
  const { t } = useTranslation();
  const { toast } = useToast();
  const {
    state, files, fileSettings, settings, updateSettings, systemPaths, progress, result,
    queue, batchResults, historyEntries, setHistoryEntries, outputFormats, presets,
    hiddenInputRef, handleFilesSelected, handleRemoveFile, handleFileFormatChange,
    handleFileOutputPathChange, handleBulkFormatChange, handleHiddenInputChange,
    handleCancel, handleOpenFile, handleOpenFolder, handleRetryFailed,
    handleRemoveHistory, handleRetransform
  } = conversion;

  const renderConvertPage = () => (
    <>
      {state === 'idle' && (
        <div className="container">
          <FileDropZone
            onFilesSelected={handleFilesSelected}
            onZipDrop={onZipDrop}
            onOpenZip={onOpenZip}
            onOpenUrl={onOpenUrl}
            onPasteClipboard={isElectron ? () => void handleClipboardPaste() : undefined}
          />
          <div style={{ textAlign: 'center', marginTop: '18px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <div style={{ marginBottom: '8px' }}>{t('formatSupport')}：{outputFormats.map(f => FORMAT_NAMES[f]).join(' · ')}</div>
            <div>{t('shortcutHint')}</div>
          </div>
          {isElectron && (
            <HomeQuickPanel
              collapsed={settings.homeQuickPanelCollapsed === true}
              onToggleCollapsed={() => updateSettings({ homeQuickPanelCollapsed: settings.homeQuickPanelCollapsed !== true })}
              onPresetPick={preset => void handlePresetQuickPick(preset)}
              onHistoryOpen={handleHistoryOpen}
              refreshKey={historyEntries.length}
            />
          )}
        </div>
      )}

      {state === 'files-selected' && (
        <div className="container">
          <div className="workspace-two-col">
            <div className="workspace-files">
              <FileList
                files={files}
                fileSettings={fileSettings}
                outputFormats={outputFormats}
                onRemove={handleRemoveFile}
                onFormatChange={handleFileFormatChange}
                onOutputPathChange={handleFileOutputPathChange}
                onBulkFormatChange={handleBulkFormatChange}
                fileBadges={fileBadges}
                onOpenTaskCenter={openTaskCenter}
              />
            </div>
            <div className="workspace-config">
              <ConversionSettings
                {...settingsProps}
                section="compact"
                onOpenAllSettings={() => { setSettingsTab('output'); setActiveNav('settings'); }}
              />
            </div>
          </div>
          <input
            ref={hiddenInputRef}
            type="file"
            multiple
            accept={ACCEPT_EXTENSIONS}
            style={{ display: 'none' }}
            onChange={handleHiddenInputChange}
          />
        </div>
      )}

      {state === 'converting' && (
        <div className="container">
          {progress && <ConversionProgress progress={progress} />}
          {queue.length > 0 && (
            <BatchResultList results={queue} isElectron={isElectron} inProgress onReset={handleResetWithZip} />
          )}
          <div style={{ textAlign: 'center', marginTop: '16px' }}>
            <button className="btn btn-secondary" onClick={handleCancel}>{t('stopConvert')}</button>
          </div>
        </div>
      )}

      {state === 'completed' && result && (
        <div className="container">
          <ConversionResult
            success={true}
            outputPath={result.outputPath}
            report={result.report}
            isElectron={isElectron}
            onOpenFile={() => handleOpenFile()}
            onOpenFolder={() => handleOpenFolder()}
            onPreview={() => result.outputPath && onPreviewRequest({ filePath: result.outputPath!, fileName: 'result', comparePath: files[0]?.path })}
            onReset={handleResetWithZip}
          />
        </div>
      )}

      {state === 'batch-completed' && (
        <div className="container">
          <BatchResultList
            results={batchResults}
            isElectron={isElectron}
            onOpenFile={handleOpenFile}
            onOpenFolder={handleOpenFolder}
            onPreview={(filePath, sourcePath) => onPreviewRequest({ filePath, fileName: 'result', comparePath: sourcePath })}
            onRetryFailed={handleRetryFailed}
            onReset={handleResetWithZip}
          />
        </div>
      )}

      {state === 'error' && result && (
        <div className="container">
          <ConversionResult
            success={false}
            error={result.error}
            isElectron={isElectron}
            onReset={handleResetWithZip}
          />
        </div>
      )}
    </>
  );

  const renderSettingsPage = () => {
    const tabs: { key: SettingsTabKey; label: string }[] = [
      { key: 'general', label: t('settingsTabGeneral') },
      { key: 'output', label: t('settingsTabOutput') },
      { key: 'presets-ai', label: t('settingsTabPresetsAi') },
      { key: 'plugins', label: t('pluginTitle') },
      { key: 'mcp', label: t('mcpTitle') },
      { key: 'diagnostics', label: t('settingsTabDiagnostics') }
    ];
    return (
      <div className="container">
        <div className="tabs" role="tablist">
          {tabs.map(tab => (
            <div
              key={tab.key}
              role="tab"
              aria-selected={settingsTab === tab.key}
              className={`tab ${settingsTab === tab.key ? 'active' : ''}`}
              onClick={() => setSettingsTab(tab.key)}
            >{tab.label}</div>
          ))}
        </div>
        {settingsTab === 'general' && <ConversionSettings {...settingsProps} section="general" />}
        {settingsTab === 'output' && <ConversionSettings {...settingsProps} section="output" />}
        {settingsTab === 'presets-ai' && <ConversionSettings {...settingsProps} section="presets-ai" />}
        {settingsTab === 'plugins' && <PluginsPanel />}
        {settingsTab === 'mcp' && <McpPanel settings={settings} onSettingsChange={updateSettings} />}
        {settingsTab === 'diagnostics' && (
          <>
            {isElectron && (
              <div className="card">
                <LocalApiPanel />
              </div>
            )}
            <div className="card">
              {isElectron && <SystemIntegrationPanel settings={settings} onSettingsChange={updateSettings} standalone mode="diagnostics" />}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <main className="app-content">
      <React.Suspense fallback={<div className="container" style={{ fontSize: '13px', color: 'var(--text-muted)' }}>…</div>}>
        {activeNav === 'convert' && renderConvertPage()}
        {activeNav === 'pdf-toolbox' && (
          <div className="container">
            <PdfToolboxView
              subTab={pdfSubTab}
              onSubTabChange={setPdfSubTab}
              recipeToLoad={recipeToLoad}
              onRecipeLoaded={onRecipeLoaded}
              pendingInputPath={pendingInput?.path}
              pendingInputRole={pendingInput?.role}
              onConsumePendingInput={onConsumePendingInput}
            />
          </div>
        )}
        {activeNav === 'doc-tools' && (
          <div className="container">
            <DocToolsView
              tab={docToolsTab}
              onTabChange={setDocToolsTab}
              externalPaths={pendingPaths}
              onExternalPathsConsumed={onConsumePendingInput}
              onOpenProofread={(filePath, fileName, proofreadLines) =>
                onPreviewRequest({ filePath, fileName, proofreadLines })}
            />
          </div>
        )}
        {activeNav === 'history' && (
          <div className="container">
            <HistoryView
              entries={historyEntries}
              locale={settings.locale}
              onOpenFile={handleOpenFile}
              onOpenFolder={handleOpenFolder}
              onPreview={(filePath, fileName, comparePath) => onPreviewRequest({ filePath, fileName, comparePath })}
              onRetransform={handleRetransform}
              onRemove={handleRemoveHistory}
              onUpdateMeta={(id, patch) =>
                void window.electronAPI?.updateHistoryMeta(id, patch).then(entries => setHistoryEntries(entries))}
              onExport={format =>
                void window.electronAPI?.exportHistory(format).then(filePath => {
                  if (filePath) toast(t('historyExportDone'), 'info');
                })}
            />
          </div>
        )}
        {activeNav === 'automation' && (
          <div className="container">
            {isElectron && (
              <div className="card">
                <ProjectBuildPanel presets={presets} />
              </div>
            )}
            {isElectron && <WorkflowPanel presets={presets} />}
            <div className="card">
              {isElectron && (
                <WatchFolderPanel settings={settings} presets={presets} onSettingsChange={updateSettings} standalone />
              )}
            </div>
            {isElectron && (
              <div className="card">
                <ScheduledTasksPanel
                  settings={settings}
                  presets={presets}
                  onSettingsChange={updateSettings}
                />
              </div>
            )}
            {isElectron && (
              <div className="card">
                <HookSettingsPanel
                  config={settings.postProcessHook || { enabled: false, scriptPath: '' }}
                  onChange={next => updateSettings({ postProcessHook: next })}
                />
              </div>
            )}
          </div>
        )}
        {activeNav === 'settings' && renderSettingsPage()}
      </React.Suspense>
    </main>
  );
};

export default MainContent;
