import React from 'react';
import FileDropZone from './components/FileDropZone';
import FileList from './components/FileList';
import ConversionSettings from './components/ConversionSettings';
import ConversionProgress from './components/ConversionProgress';
import ConversionResult from './components/ConversionResult';
import BatchResultList from './components/BatchResultList';
import Header from './components/Header';
import { useConversion } from './hooks/useConversion';
import { ACCEPT_EXTENSIONS } from './utils/file';

const App: React.FC = () => {
  const {
    state,
    files,
    fileSettings,
    defaultOutputDir,
    setDefaultOutputDir,
    progress,
    result,
    batchResults,
    hiddenInputRef,
    handleFilesSelected,
    handleAddMore,
    handleHiddenInputChange,
    handleRemoveFile,
    handleFileFormatChange,
    handleFileOutputPathChange,
    handleConvert,
    handleOpenFile,
    handleOpenFolder,
    handleReset
  } = useConversion();

  const isElectron = !!window.electronAPI;

  return (
    <div className="container">
      <Header />

      {state === 'idle' && <FileDropZone onFilesSelected={handleFilesSelected} />}

      {state === 'files-selected' && (
        <>
          <FileList
            files={files}
            fileSettings={fileSettings}
            onRemove={handleRemoveFile}
            onFormatChange={handleFileFormatChange}
            onOutputPathChange={handleFileOutputPathChange}
          />
          <ConversionSettings
            defaultOutputDir={defaultOutputDir}
            onDefaultOutputDirChange={setDefaultOutputDir}
          />
          <input
            ref={hiddenInputRef}
            type="file"
            multiple
            accept={ACCEPT_EXTENSIONS}
            style={{ display: 'none' }}
            onChange={handleHiddenInputChange}
          />
          <div style={{ textAlign: 'center', marginTop: '20px', display: 'flex', gap: '12px', justifyContent: 'center' }}>
            <button className="btn btn-secondary" onClick={handleAddMore}>继续添加文件</button>
            <button className="btn btn-primary" onClick={handleConvert} disabled={files.length === 0}>
              {files.length > 1 ? `批量转换 (${files.length} 个文件)` : '开始转换'}
            </button>
          </div>
        </>
      )}

      {state === 'converting' && progress && <ConversionProgress progress={progress} />}

      {state === 'completed' && result && (
        <ConversionResult
          success={true}
          outputPath={result.outputPath}
          isElectron={isElectron}
          onOpenFile={handleOpenFile}
          onOpenFolder={() => handleOpenFolder()}
          onReset={handleReset}
        />
      )}

      {state === 'batch-completed' && (
        <BatchResultList
          results={batchResults}
          isElectron={isElectron}
          onOpenFolder={handleOpenFolder}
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
    </div>
  );
};

export default App;
