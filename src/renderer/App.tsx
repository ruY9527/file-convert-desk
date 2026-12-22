import React, { useEffect, useState } from 'react';
import type { Locale } from '../types';
import FileDropZone from './components/FileDropZone';
import FileList from './components/FileList';
import ConversionSettings from './components/ConversionSettings';
import ConversionProgress from './components/ConversionProgress';
import ConversionResult from './components/ConversionResult';
import BatchResultList from './components/BatchResultList';
import PasswordModal from './components/PasswordModal';
import AiDiffModal from './components/AiDiffModal';
import PreviewModal from './components/PreviewModal';
import HistoryView from './components/HistoryView';
import PdfToolboxView from './components/PdfToolboxView';
import Header from './components/Header';
import { I18nProvider, useTranslation } from '../i18n/I18nProvider';
import { useConversion } from './hooks/useConversion';
import { ACCEPT_EXTENSIONS } from './utils/file';

const AppContent: React.FC = () => {
  const { locale, t } = useTranslation();
  const {
    state,
    files,
    fileSettings,
    settings,
    systemPaths,
    updateSettings,
    progress,
    result,
    queue,
    batchResults,
    passwordRequest,
    aiDiffRequest,
    handleAiDiffApply,
    handleAiDiffKeep,
    historyEntries,
    outputFormats,
    presets,
    hiddenInputRef,
    handleFilesSelected,
    handleAddMore,
    handleHiddenInputChange,
    handleRemoveFile,
    handleFileFormatChange,
    handleFileOutputPathChange,
    handleBulkFormatChange,
    handleConvert,
    handleCancel,
    handleRetryFailed,
    handlePasswordSubmit,
    handlePasswordCancel,
    handleRemoveHistory,
    handleClearHistory,
    handleRetransform,
    handleOpenFile,
    handleOpenFolder,
    handleReset,
    handleApplyPreset,
    handleSavePreset,
    handleRenamePreset,
    handleDeletePreset,
    handleExportPresets,
    handleImportPresets
  } = useConversion();

  useEffect(() => {
    if (window.electronAPI || settings.themeMode === 'system') return;
    document.documentElement.setAttribute('data-theme', settings.themeMode);
  }, [settings.themeMode]);

  const [activeTab, setActiveTab] = useState<'convert' | 'history' | 'pdf-toolbox'>('convert');
  const [previewRequest, setPreviewRequest] = useState<{ filePath: string; fileName: string; comparePath?: string } | null>(null);
  const isElectron = !!window.electronAPI;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        void handleAddMore();
      }
      if (modifier && event.key === 'Enter') {
        event.preventDefault();
        if (state === 'files-selected') void handleConvert();
      }
      if (event.key === 'Escape') {
        setPreviewRequest(null);
        handlePasswordCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, handleAddMore, handleConvert, handlePasswordCancel]);

  return (
    <div className="container">
      <Header />

      <div className="tabs">
        <div
          className={`tab ${activeTab === 'convert' ? 'active' : ''}`}
          onClick={() => setActiveTab('convert')}
        >{t('tabConvert')}</div>
        <div
          className={`tab ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >{t('tabHistory')}</div>
        <div
          className={`tab ${activeTab === 'pdf-toolbox' ? 'active' : ''}`}
          onClick={() => setActiveTab('pdf-toolbox')}
        >{t('tabPdfToolbox')}</div>
      </div>

      {activeTab === 'convert' && (
        <>
          {state === 'idle' && <FileDropZone onFilesSelected={handleFilesSelected} />}

          {state === 'files-selected' && (
            <>
              <FileList
                files={files}
                fileSettings={fileSettings}
                outputFormats={outputFormats}
                onRemove={handleRemoveFile}
                onFormatChange={handleFileFormatChange}
                onOutputPathChange={handleFileOutputPathChange}
                onBulkFormatChange={handleBulkFormatChange}
              />
              <ConversionSettings
                settings={settings}
                systemPaths={systemPaths}
                presets={presets}
                targetFormat={settings.lastTargetFormat}
                onSettingsChange={updateSettings}
                onApplyPreset={handleApplyPreset}
                onSavePreset={handleSavePreset}
                onRenamePreset={handleRenamePreset}
                onDeletePreset={handleDeletePreset}
                onExportPresets={handleExportPresets}
                onImportPresets={handleImportPresets}
              />
              <input
                ref={hiddenInputRef}
                type="file"
                multiple
                accept={ACCEPT_EXTENSIONS}
                style={{ display: 'none' }}
                onChange={handleHiddenInputChange}
              />
              <div style={{ textAlign: 'center', marginTop: '20px', display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" onClick={handleAddMore}>{t('addMore')}</button>
                <button className="btn btn-primary" onClick={handleConvert} disabled={files.length === 0}>
                  {files.length > 1 ? t('batchConvert', { count: files.length }) : t('startConvert')}
                </button>
              </div>
              <div style={{ textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)', marginTop: '10px' }}>
                {t('shortcutHint')}
              </div>
            </>
          )}

          {state === 'converting' && (
            <>
              {progress && <ConversionProgress progress={progress} />}
              {queue.length > 0 && (
                <BatchResultList results={queue} isElectron={isElectron} inProgress onReset={handleReset} />
              )}
              <div style={{ textAlign: 'center' }}>
                <button className="btn btn-secondary" onClick={handleCancel}>{t('stopConvert')}</button>
              </div>
            </>
          )}

          {state === 'completed' && result && (
            <ConversionResult
              success={true}
              outputPath={result.outputPath}
              isElectron={isElectron}
              onOpenFile={() => handleOpenFile()}
              onOpenFolder={() => handleOpenFolder()}
              onPreview={() => result.outputPath && setPreviewRequest({ filePath: result.outputPath!, fileName: 'result', comparePath: files[0]?.path })}
              onReset={handleReset}
            />
          )}

          {state === 'batch-completed' && (
            <BatchResultList
              results={batchResults}
              isElectron={isElectron}
              onOpenFile={handleOpenFile}
              onOpenFolder={handleOpenFolder}
              onPreview={(filePath, sourcePath) => setPreviewRequest({ filePath, fileName: 'result', comparePath: sourcePath })}
              onRetryFailed={handleRetryFailed}
              onReset={handleReset}
            />
          )}

          {state === 'error' && result && (
            <ConversionResult
              success={false}
              error={result.error}
              isElectron={isElectron}
              onReset={handleReset}
            />
          )}
        </>
      )}

      {activeTab === 'pdf-toolbox' && <PdfToolboxView />}

      {activeTab === 'history' && (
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
      )}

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
    </div>
  );
};

const App: React.FC = () => {
  const [locale, setLocale] = useState<Locale>('zh-CN');

  useEffect(() => {
    const applyTheme = (resolved: 'light' | 'dark') => {
      document.documentElement.setAttribute('data-theme', resolved);
    };
    if (!window.electronAPI) {
      applyTheme('light');
      return;
    }
    window.electronAPI.getSettings()
      .then(settings => { if (settings?.locale) setLocale(settings.locale); })
      .catch(() => {});
    window.electronAPI.getLocale()
      .then(value => { if (value) setLocale(value); })
      .catch(() => {});
    window.electronAPI.getTheme()
      .then(theme => applyTheme(theme.resolved))
      .catch(() => applyTheme('light'));
    window.electronAPI.onThemeChanged(theme => applyTheme(theme.resolved));
    return () => window.electronAPI?.removeThemeChangedListener();
  }, []);

  return (
    <I18nProvider locale={locale}>
      <AppContent />
    </I18nProvider>
  );
};

export default App;
