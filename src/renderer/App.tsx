import React, { useEffect, useState } from 'react';
import FileDropZone from './components/FileDropZone';
import FileList from './components/FileList';
import ConversionSettings from './components/ConversionSettings';
import ConversionProgress from './components/ConversionProgress';
import ConversionResult from './components/ConversionResult';
import BatchResultList from './components/BatchResultList';
import PasswordModal from './components/PasswordModal';
import PreviewModal from './components/PreviewModal';
import HistoryView from './components/HistoryView';
import Header from './components/Header';
import { useConversion } from './hooks/useConversion';
import { ACCEPT_EXTENSIONS } from './utils/file';

const App: React.FC = () => {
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
    historyEntries,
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
    handleReset
  } = useConversion();

  const [activeTab, setActiveTab] = useState<'convert' | 'history'>('convert');
  const [previewRequest, setPreviewRequest] = useState<{ filePath: string; fileName: string } | null>(null);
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
        >转换文件</div>
        <div
          className={`tab ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >历史记录</div>
      </div>

      {activeTab === 'convert' && (
        <>
          {state === 'idle' && <FileDropZone onFilesSelected={handleFilesSelected} />}

          {state === 'files-selected' && (
            <>
              <FileList
                files={files}
                fileSettings={fileSettings}
                onRemove={handleRemoveFile}
                onFormatChange={handleFileFormatChange}
                onOutputPathChange={handleFileOutputPathChange}
                onBulkFormatChange={handleBulkFormatChange}
              />
              <ConversionSettings
                settings={settings}
                systemPaths={systemPaths}
                onSettingsChange={updateSettings}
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
                <button className="btn btn-secondary" onClick={handleAddMore}>继续添加文件</button>
                <button className="btn btn-primary" onClick={handleConvert} disabled={files.length === 0}>
                  {files.length > 1 ? `批量转换 (${files.length} 个文件)` : '开始转换'}
                </button>
              </div>
              <div style={{ textAlign: 'center', fontSize: '12px', color: '#999', marginTop: '10px' }}>
                快捷键：Ctrl/Cmd + O 添加文件，Ctrl/Cmd + Enter 开始转换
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
                <button className="btn btn-secondary" onClick={handleCancel}>停止转换</button>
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
              onPreview={() => result.outputPath && setPreviewRequest({ filePath: result.outputPath!, fileName: '转换结果' })}
              onReset={handleReset}
            />
          )}

          {state === 'batch-completed' && (
            <BatchResultList
              results={batchResults}
              isElectron={isElectron}
              onOpenFile={handleOpenFile}
              onOpenFolder={handleOpenFolder}
              onPreview={(filePath) => setPreviewRequest({ filePath, fileName: '转换结果' })}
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

      {activeTab === 'history' && (
        <HistoryView
          entries={historyEntries}
          onOpenFile={handleOpenFile}
          onOpenFolder={handleOpenFolder}
          onPreview={(filePath, fileName) => setPreviewRequest({ filePath, fileName })}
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

      {previewRequest && (
        <PreviewModal
          filePath={previewRequest.filePath}
          fileName={previewRequest.fileName}
          onClose={() => setPreviewRequest(null)}
        />
      )}
    </div>
  );
};

export default App;
