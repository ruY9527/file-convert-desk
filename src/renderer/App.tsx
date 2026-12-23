import React, { useEffect, useState } from 'react';
import type { ConversionPreset, FileInfo, HistoryEntry, Locale } from '../types';
import FileDropZone from './components/FileDropZone';
import FileList from './components/FileList';
import ConversionSettings from './components/ConversionSettings';
import ConversionProgress from './components/ConversionProgress';
import ConversionResult from './components/ConversionResult';
import BatchResultList from './components/BatchResultList';
import PasswordModal from './components/PasswordModal';
import AiDiffModal from './components/AiDiffModal';
import PreviewModal from './components/PreviewModal';
import RedactModal from './components/RedactModal';
import HomeQuickPanel from './components/HomeQuickPanel';
import HookSettingsPanel from './components/HookSettingsPanel';
import { useToast } from './components/ToastProvider';
import HistoryView from './components/HistoryView';
import PdfToolboxView from './components/PdfToolboxView';
import Sidebar, { NavKey } from './components/Sidebar';
import SystemIntegrationPanel from './components/SystemIntegrationPanel';
import WatchFolderPanel from './components/WatchFolderPanel';
import { ToastProvider } from './components/ToastProvider';
import { DialogProvider } from './components/DialogProvider';
import { I18nProvider, useTranslation } from '../i18n/I18nProvider';
import { LOCALES } from '../i18n';
import { useConversion } from './hooks/useConversion';
import { ACCEPT_EXTENSIONS, FORMAT_NAMES } from './utils/file';

const CLEAR_ICON = '🗑️';

type SettingsTab = 'general' | 'output' | 'presets-ai' | 'diagnostics';

const AppContent: React.FC<{ conversion: ReturnType<typeof useConversion> }> = ({ conversion }) => {
  const { locale, t } = useTranslation();
  const { toast } = useToast();
  const {
    state, files, fileSettings, settings, systemPaths, updateSettings,
    progress, result, queue, batchResults, passwordRequest, aiDiffRequest,
    handleAiDiffApply, handleAiDiffKeep, historyEntries, outputFormats, presets,
    hiddenInputRef, handleFilesSelected, handleAddMore, handleHiddenInputChange,
    handleRemoveFile, handleFileFormatChange, handleFileOutputPathChange,
    handleBulkFormatChange, handleConvert, handleCancel, handleRetryFailed,
    handlePasswordSubmit, handlePasswordCancel, handleRemoveHistory,
    handleClearHistory, handleRetransform, handleOpenFile, handleOpenFolder,
    handleReset, handleApplyPreset, handleSavePreset, handleRenamePreset,
    handleDeletePreset, handleExportPresets, handleImportPresets
  } = conversion;

  const [activeNav, setActiveNav] = useState<NavKey>('convert');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  const [previewRequest, setPreviewRequest] = useState<{ filePath: string; fileName: string; comparePath?: string } | null>(null);
  const [redactOpen, setRedactOpen] = useState(false);
  const [redactInitialPath, setRedactInitialPath] = useState<string | undefined>(undefined);
  const [helpOpen, setHelpOpen] = useState(false);
  const isElectron = !!window.electronAPI;

  // 由 settings.locale 驱动 I18nProvider（在 App 根完成），此处同步主题到 data-theme
  useEffect(() => {
    if (!window.electronAPI) {
      const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      const resolved = settings.themeMode === 'system' ? (prefersDark ? 'dark' : 'light') : settings.themeMode;
      setResolvedTheme(resolved);
      return;
    }
    window.electronAPI.getTheme()
      .then(theme => setResolvedTheme(theme.resolved))
      .catch(() => setResolvedTheme('light'));
    window.electronAPI.onThemeChanged(theme => setResolvedTheme(theme.resolved));
    return () => window.electronAPI?.removeThemeChangedListener();
  }, [settings.themeMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
  }, [resolvedTheme]);

  const toggleTheme = () => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    updateSettings({ themeMode: next });
    if (!isElectron) setResolvedTheme(next);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        setActiveNav('convert');
        void handleAddMore();
      }
      if (modifier && event.key === 'Enter') {
        event.preventDefault();
        if (activeNav === 'convert' && state === 'files-selected') void handleConvert();
      }
      if (event.key === 'Escape') {
        setPreviewRequest(null);
        setHelpOpen(false);
        handlePasswordCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, activeNav, handleAddMore, handleConvert, handlePasswordCancel]);

  const titleKey: Record<NavKey, 'tabConvert' | 'tabPdfToolbox' | 'tabHistory' | 'navAutomation' | 'navSettings'> = {
    convert: 'tabConvert',
    'pdf-toolbox': 'tabPdfToolbox',
    history: 'tabHistory',
    automation: 'navAutomation',
    settings: 'navSettings'
  };

  const settingsProps = {
    settings,
    systemPaths,
    presets,
    targetFormat: settings.lastTargetFormat,
    onSettingsChange: updateSettings,
    onApplyPreset: handleApplyPreset,
    onSavePreset: handleSavePreset,
    onRenamePreset: handleRenamePreset,
    onDeletePreset: handleDeletePreset,
    onExportPresets: handleExportPresets,
    onImportPresets: handleImportPresets
  };

  const handlePresetQuickPick = async (preset: ConversionPreset) => {
    if (!window.electronAPI) return;
    const paths = await window.electronAPI.selectFiles();
    if (paths.length === 0) return;
    const infos: FileInfo[] = [];
    for (const filePath of paths) {
      try { infos.push(await window.electronAPI.getFileInfo(filePath)); } catch { /* 跳过失效路径 */ }
    }
    if (infos.length === 0) return;
    handleFilesSelected(infos);
    handleApplyPreset(preset);
  };

  const handleHistoryOpen = (entry: HistoryEntry) => {
    if (!entry.outputPath || !window.electronAPI) return;
    window.electronAPI.openFile(entry.outputPath).catch(() => toast(t('errNotFound'), 'error'));
  };

  const renderConvertPage = () => (
    <>
      {state === 'idle' && (
        <div className="container">
          <FileDropZone onFilesSelected={handleFilesSelected} />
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
            <div className="card workspace-files" style={{ marginBottom: 0 }}>
              <FileList
                files={files}
                fileSettings={fileSettings}
                outputFormats={outputFormats}
                onRemove={handleRemoveFile}
                onFormatChange={handleFileFormatChange}
                onOutputPathChange={handleFileOutputPathChange}
                onBulkFormatChange={handleBulkFormatChange}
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
            <BatchResultList results={queue} isElectron={isElectron} inProgress onReset={handleReset} />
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
            onPreview={() => result.outputPath && setPreviewRequest({ filePath: result.outputPath!, fileName: 'result', comparePath: files[0]?.path })}
            onReset={handleReset}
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
            onPreview={(filePath, sourcePath) => setPreviewRequest({ filePath, fileName: 'result', comparePath: sourcePath })}
            onRetryFailed={handleRetryFailed}
            onReset={handleReset}
          />
        </div>
      )}

      {state === 'error' && result && (
        <div className="container">
          <ConversionResult
            success={false}
            error={result.error}
            isElectron={isElectron}
            onReset={handleReset}
          />
        </div>
      )}
    </>
  );

  const renderSettingsPage = () => {
    const tabs: { key: SettingsTab; label: string }[] = [
      { key: 'general', label: t('settingsTabGeneral') },
      { key: 'output', label: t('settingsTabOutput') },
      { key: 'presets-ai', label: t('settingsTabPresetsAi') },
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
        {settingsTab === 'diagnostics' && (
          <div className="card">
            {isElectron && <SystemIntegrationPanel settings={settings} onSettingsChange={updateSettings} standalone mode="diagnostics" />}
          </div>
        )}
      </div>
    );
  };

  const showActionBar = activeNav === 'convert' && state === 'files-selected';

  return (
    <div className="app-shell">
      <Sidebar
        activeNav={activeNav}
        onNavChange={setActiveNav}
        themeMode={settings.themeMode}
        resolvedTheme={resolvedTheme}
        onToggleTheme={toggleTheme}
        onOpenHelp={() => setHelpOpen(true)}
      />

      <div className="app-main">
        <header className="topbar">
          <h2>{t(titleKey[activeNav])}</h2>
          <div className="topbar-actions">
            {isElectron && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                title={t('redactTitle')}
                onClick={() => { setRedactInitialPath(undefined); setRedactOpen(true); }}
              >
                🛡️ {t('redactTitle')}
              </button>
            )}
            <select
              className="select select-sm"
              style={{ width: 'auto' }}
              aria-label={t('languageTitle')}
              value={locale}
              onChange={e => updateSettings({ locale: e.target.value as Locale })}
            >
              {LOCALES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <button type="button" className="btn btn-secondary btn-sm" onClick={toggleTheme} title={t('themeToggle')}>
              {resolvedTheme === 'dark' ? '🌙' : '☀️'}
            </button>
          </div>
        </header>

        <main className="app-content">
          {activeNav === 'convert' && renderConvertPage()}
          {activeNav === 'pdf-toolbox' && <div className="container"><PdfToolboxView /></div>}
          {activeNav === 'history' && (
            <div className="container">
              <HistoryView
                entries={historyEntries}
                locale={locale}
                onOpenFile={handleOpenFile}
                onOpenFolder={handleOpenFolder}
                onPreview={(filePath, fileName, comparePath) => setPreviewRequest({ filePath, fileName, comparePath })}
                onRetransform={handleRetransform}
                onRemove={handleRemoveHistory}
                onClear={handleClearHistory}
              />
            </div>
          )}
          {activeNav === 'automation' && (
            <div className="container">
              <div className="card">
                {isElectron && (
                  <WatchFolderPanel settings={settings} presets={presets} onSettingsChange={updateSettings} standalone />
                )}
              </div>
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
        </main>

        {showActionBar && (
          <div className="action-bar">
            <div className="action-bar-info">
              {t('selectedFiles')}：{files.length}
            </div>
            <div className="action-bar-actions">
              {isElectron && files.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  title={t('redactTitle')}
                  onClick={() => { setRedactInitialPath(files[0].path); setRedactOpen(true); }}
                >🛡️ {t('redactTitle')}</button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleReset}>
                {CLEAR_ICON} {t('historyClear')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleAddMore()}>
                {t('addMore')}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleConvert} disabled={files.length === 0}>
                {files.length > 1 ? t('batchConvert', { count: files.length }) : t('startConvert')}
              </button>
            </div>
          </div>
        )}
      </div>

      {passwordRequest && (
        <PasswordModal
          fileName={passwordRequest.fileName}
          error={passwordRequest.error}
          onSubmit={handlePasswordSubmit}
          onCancel={handlePasswordCancel}
        />
      )}

      {aiDiffRequest && (
        <AiDiffModal
          before={aiDiffRequest.before}
          after={aiDiffRequest.after}
          onApply={handleAiDiffApply}
          onKeep={handleAiDiffKeep}
        />
      )}

      {previewRequest && (
        <PreviewModal
          filePath={previewRequest.filePath}
          fileName={previewRequest.fileName}
          comparePath={previewRequest.comparePath}
          onClose={() => setPreviewRequest(null)}
        />
      )}

      {redactOpen && (
        <RedactModal
          initialFilePath={redactInitialPath}
          onClose={() => setRedactOpen(false)}
          onUseAsInput={async outputPath => {
            try {
              const info = await window.electronAPI?.getFileInfo(outputPath);
              if (info) {
                handleFilesSelected([info]);
                setActiveNav('convert');
                setRedactOpen(false);
              }
            } catch {
              // 保持弹窗打开，用户仍可直接打开副本所在目录
            }
          }}
        />
      )}

      {helpOpen && (
        <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) setHelpOpen(false); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={t('helpShortcut')} style={{ maxWidth: '520px' }}>
            <div className="modal-title">{t('helpShortcut')}</div>
            <div className="modal-body">
              <div style={{ marginBottom: '12px' }}>
                <strong>{t('formatSupport')}</strong>：{outputFormats.map(f => FORMAT_NAMES[f]).join('、')}
              </div>
              <div style={{ lineHeight: 1.9 }}>
                <div><code>Ctrl / ⌘ + O</code> — {t('addMore')}</div>
                <div><code>Ctrl / ⌘ + Enter</code> — {t('startConvert')}</div>
                <div><code>Esc</code> — {t('previewClose')}</div>
              </div>
              <div style={{ marginTop: '12px', fontSize: '12px', color: 'var(--text-muted)' }}>
                {t('appSubtitle')}
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setHelpOpen(false)}>{t('confirm')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/** 在 Toast/Dialog Provider 内初始化 useConversion，并以 settings.locale 驱动全局 i18n */
const AppRoot: React.FC = () => {
  const conversion = useConversion();
  return (
    <I18nProvider locale={conversion.settings.locale}>
      <AppContent conversion={conversion} />
    </I18nProvider>
  );
};

const App: React.FC = () => (
  <ToastProvider>
    <DialogProvider>
      <AppRoot />
    </DialogProvider>
  </ToastProvider>
);

export default App;
