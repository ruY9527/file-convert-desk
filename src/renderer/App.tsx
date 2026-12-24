import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DuplicateCheckResult } from '../main/duplicate-check';
import type { ConversionPreset, FileFormat, FileInfo, HistoryEntry } from '../types';
import FileDropZone from './components/FileDropZone';
import FileList from './components/FileList';
import ConversionSettings from './components/ConversionSettings';
import ConversionProgress from './components/ConversionProgress';
import ConversionResult from './components/ConversionResult';
import BatchResultList from './components/BatchResultList';
import PasswordModal from './components/PasswordModal';
import AiDiffModal from './components/AiDiffModal';
import RedactModal from './components/RedactModal';
import HomeQuickPanel from './components/HomeQuickPanel';
import HookSettingsPanel from './components/HookSettingsPanel';
import HelpModal from './components/HelpModal';
import WhatsNewModal from './components/WhatsNewModal';
import OnboardingModal from './components/OnboardingModal';
import ZipImportModal from './components/ZipImportModal';
import UrlConvertModal from './components/UrlConvertModal';
import GlobalDropOverlay from './components/GlobalDropOverlay';
import { useToast, ToastProvider } from './components/ToastProvider';
import { useDialogs, DialogProvider } from './components/DialogProvider';
import Sidebar, { NavKey, NAV_ORDER } from './components/Sidebar';
import SystemIntegrationPanel from './components/SystemIntegrationPanel';
import WatchFolderPanel from './components/WatchFolderPanel';
import ScheduledTasksPanel from './components/ScheduledTasksPanel';
import ProjectBuildPanel from './components/ProjectBuildPanel';
import PluginsPanel from './components/PluginsPanel';
import LocalApiPanel from './components/LocalApiPanel';
import McpPanel from './components/McpPanel';
import DocsModal from './components/DocsModal';
import TaskCenterDrawer from './components/TaskCenterDrawer';
import DuplicateConfirmModal from './components/DuplicateConfirmModal';
import CommandPalette from './components/CommandPalette';
import { buildCommandRegistry, SettingsTabKey } from './components/command-registry';
import type { SubTab } from './components/pdf-tools/types';
import type { FileDuplicateBadge } from './components/FileList';
import { Plus, Folder, Shield, Trash } from './components/Icons';
import { I18nProvider, useTranslation } from '../i18n/I18nProvider';
import { useConversion } from './hooks/useConversion';
import { useJobQueue } from './hooks/useJobQueue';
import { ACCEPT_EXTENSIONS, FORMAT_NAMES, pathsToFileInfos } from './utils/file';

// 非首屏重型面板按需懒加载，缩短冷启动首屏脚本解析时间
const PdfToolboxView = React.lazy(() => import('./components/PdfToolboxView'));
const DocToolsView = React.lazy(() => import('./components/DocToolsView'));
const HistoryView = React.lazy(() => import('./components/HistoryView'));
const PreviewModal = React.lazy(() => import('./components/PreviewModal'));

type SettingsTab = SettingsTabKey;

const AppContent: React.FC<{ conversion: ReturnType<typeof useConversion> }> = ({ conversion }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { confirm } = useDialogs();
  const {
    state, files, fileSettings, settings, systemPaths, updateSettings,
    progress, result, queue, batchResults, passwordRequest, aiDiffRequest,
    handleAiDiffApply, handleAiDiffKeep, historyEntries, setHistoryEntries, outputFormats, presets,
    hiddenInputRef, handleFilesSelected, handleAppendFiles, handleAddMore, handleHiddenInputChange,
    handleRemoveFile, handleFileFormatChange, handleFileOutputPathChange,
    handleBulkFormatChange, handleConvert, duplicatePending, resolveDuplicate, closeDuplicate,
    handleCancel, handleRetryFailed,
    handlePasswordSubmit, handlePasswordCancel, handleRemoveHistory,
    handleClearHistory, handleRetransform, handleOpenFile, handleOpenFolder,
    handleReset, handleApplyPreset, handleSavePreset, handleRenamePreset,
    handleDeletePreset, handleExportPresets, handleImportPresets
  } = conversion;

  const [activeNav, setActiveNav] = useState<NavKey>('convert');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [pdfSubTab, setPdfSubTab] = useState<SubTab>('merge');
  const [pdfRecipes, setPdfRecipes] = useState<import('../main/pdf-pipeline').PdfPipelineRecipe[]>([]);
  const [recipeToLoad, setRecipeToLoad] = useState<string | undefined>(undefined);
  const [docToolsTab, setDocToolsTab] = useState<'diff' | 'split' | 'stats' | 'ocr' | 'assets'>('diff');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  const [appVersion, setAppVersion] = useState<string>(__APP_VERSION__);
  const [previewRequest, setPreviewRequest] = useState<{ filePath: string; fileName: string; comparePath?: string; proofreadLines?: number[] } | null>(null);
  const [redactOpen, setRedactOpen] = useState(false);
  const [redactInitialPath, setRedactInitialPath] = useState<string | undefined>(undefined);
  const [helpOpen, setHelpOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [zipPath, setZipPath] = useState<string | null>(null);
  const [urlModalOpen, setUrlModalOpen] = useState(false);
  const zipPendingRef = useRef<{ tempDir: string; repack: boolean; sourceZip: string } | null>(null);
  const isElectron = !!window.electronAPI;
  const sidebarCollapsed = settings.sidebarCollapsed === true;
  const pendingCount = (state === 'files-selected' || state === 'converting') ? files.length : 0;
  const {
    snapshot: jobSnapshot, actions: jobActions,
    drawerOpen: taskCenterOpen, openDrawer: openTaskCenter, closeDrawer: closeTaskCenter
  } = useJobQueue();

  // v3.2：FileList 行尾徽章——实时队列中进度来自 jobs-snapshot，已转过来自 jobs-check-duplicates
  const [fileDupChecks, setFileDupChecks] = useState<DuplicateCheckResult[]>([]);
  useEffect(() => {
    if (!window.electronAPI || files.length === 0) {
      setFileDupChecks([]);
      return;
    }
    let cancelled = false;
    window.electronAPI.jobsCheckDuplicates(
      files.map((file, index) => ({
        inputPath: file.path,
        targetFormat: (fileSettings[index] || { targetFormat: settings.lastTargetFormat }).targetFormat
      }))
    ).then(res => { if (!cancelled) setFileDupChecks(res); }).catch(() => {});
    return () => { cancelled = true; };
  }, [files, fileSettings, settings.lastTargetFormat]);

  const fileBadges = useMemo<Record<string, FileDuplicateBadge>>(() => {
    const badges: Record<string, FileDuplicateBadge> = {};
    const key = (p: string, fmt: string) => `${p.replace(/\\/g, '/').toLowerCase()}|${fmt}`;
    const activeByKey = new Map<string, number>();
    for (const job of jobSnapshot.jobs) {
      if (job.status !== 'running' && job.status !== 'pending') continue;
      const k = key(job.inputPath, job.options.targetFormat);
      activeByKey.set(k, Math.max(activeByKey.get(k) ?? 0, job.progress));
    }
    files.forEach((file, index) => {
      const fmt = (fileSettings[index] || { targetFormat: settings.lastTargetFormat }).targetFormat;
      const k = key(file.path, fmt);
      const progress = activeByKey.get(k);
      if (progress !== undefined) {
        badges[file.path] = { kind: 'active', progress };
      } else if (settings.warnDuplicateCompleted !== false) {
        const norm = file.path.replace(/\\/g, '/').toLowerCase();
        const hit = fileDupChecks.find(check =>
          check.status === 'recent-completed' &&
          check.inputPath.replace(/\\/g, '/').toLowerCase() === norm
        );
        if (hit) {
          badges[file.path] = {
            kind: 'completed',
            hint: hit.recentEntry?.outputPath
              ? `${t('dupBadgeConverted')} · ${hit.recentEntry.outputPath}`
              : undefined
          };
        }
      }
    });
    return badges;
  }, [files, fileSettings, settings.lastTargetFormat, settings.warnDuplicateCompleted, jobSnapshot.jobs, fileDupChecks, t]);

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

  const whatsNewCheckedRef = React.useRef(false);
  useEffect(() => {
    window.electronAPI?.getAppVersion().then(setAppVersion).catch(() => { /* 保留构建常量版本 */ });
    // v2.7 阶段 4：升级后仅首次启动弹出一次 What's New；v3.0 全新安装优先弹 3 步引导，二者互斥
    if (!window.electronAPI || whatsNewCheckedRef.current) return;
    whatsNewCheckedRef.current = true;
    void Promise.all([
      window.electronAPI.getOnboardingState(),
      window.electronAPI.getSettings(),
      window.electronAPI.getAppVersion()
    ])
      .then(([onboarding, saved, version]) => {
        if (onboarding.shouldShow) {
          setOnboardingOpen(true);
          // 全新安装跳过 What's New，避免首启叠加弹窗；仍记录版本以免下次补弹
          void window.electronAPI?.updateSettings({ lastSeenVersion: version });
          return;
        }
        if (saved.lastSeenVersion !== version) {
          setWhatsNewOpen(true);
          void window.electronAPI?.updateSettings({ lastSeenVersion: version });
        }
      })
      .catch(() => { /* 忽略设置读取异常，不阻塞启动 */ });
  }, []);

  const handleOnboardingClose = useCallback(() => {
    setOnboardingOpen(false);
    updateSettings({ onboardingCompleted: true });
  }, [updateSettings]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
  }, [resolvedTheme]);

  const toggleTheme = () => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    updateSettings({ themeMode: next });
    if (!isElectron) setResolvedTheme(next);
  };

  const toggleSidebar = useCallback(() => {
    updateSettings({ sidebarCollapsed: !(settings.sidebarCollapsed === true) });
  }, [settings.sidebarCollapsed, updateSettings]);

  // v3.3 阶段 4：聚合通知点击展开任务中心；Jump List / Dock 单实例快捷跳转
  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.onOpenTaskCenter(() => openTaskCenter());
    window.electronAPI.onShellNav(key => {
      if (key === 'tasks') openTaskCenter();
      else if (key === 'redact') {
        setActiveNav('convert');
        setRedactInitialPath(undefined);
        setRedactOpen(true);
      } else setActiveNav(key);
    });
    return () => {
      window.electronAPI?.removeOpenTaskCenterListener();
      window.electronAPI?.removeShellNavListener();
    };
  }, [openTaskCenter]);

  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);

  // v3.4 阶段 1：仅用户主动触发的剪贴板即贴即转（零后台轮询）
  const handleClipboardPaste = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      const pasted = await window.electronAPI.clipboardPaste();
      if (!pasted) {
        toast(t('clipboardEmpty'), 'info');
        return;
      }
      const info = await window.electronAPI.getFileInfo(pasted.filePath);
      info.name = pasted.name;
      setActiveNav('convert');
      handleAppendFiles([info], []);
      toast(t('clipboardPasted', { name: pasted.name }), 'info');
    } catch (error) {
      toast(t('clipboardFailed', { error: error instanceof Error ? error.message : String(error) }), 'error');
    }
  }, [handleAppendFiles, t, toast]);

  // v2.6 全局快捷键：1~5 导航、逗号设置、B 折叠侧边栏、O 添加文件、Enter 转换、Esc 关闭弹窗
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      // v3.3 阶段 1：全局 Ctrl/Cmd + K 命令面板（输入框内与其他弹窗之上均可用）
      if (modifier && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(open => !open);
        return;
      }
      const modalOpen = helpOpen || whatsNewOpen || onboardingOpen || docsOpen || previewRequest !== null || redactOpen || !!passwordRequest || taskCenterOpen || duplicatePending !== null || paletteOpen;
      // v3.4 阶段 1：Ctrl/Cmd + V 仅在非可编辑区触发，避免干扰输入框正常粘贴
      if (modifier && !event.altKey && event.key.toLowerCase() === 'v' && !modalOpen) {
        const target = event.target as HTMLElement | null;
        const editable = target && (
          target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
          || target.tagName === 'SELECT' || target.isContentEditable
        );
        if (!editable) {
          event.preventDefault();
          void handleClipboardPaste();
          return;
        }
      }
      if (modifier && !event.altKey && !modalOpen) {
        const key = event.key.toLowerCase();
        if (/^[1-6]$/.test(key)) {
          event.preventDefault();
          setActiveNav(NAV_ORDER[Number(key) - 1]);
          return;
        }
        if (key === ',') {
          event.preventDefault();
          setActiveNav('settings');
          return;
        }
        if (key === 'b') {
          event.preventDefault();
          toggleSidebar();
          return;
        }
        if (key === 'o') {
          event.preventDefault();
          setActiveNav('convert');
          void handleAddMore();
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          if (activeNav === 'convert' && state === 'files-selected') void handleConvert();
          return;
        }
      }
      if (event.key === 'Escape') {
        setPreviewRequest(null);
        setHelpOpen(false);
        setWhatsNewOpen(false);
        setDocsOpen(false);
        handlePasswordCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, activeNav, handleAddMore, handleConvert, handlePasswordCancel, toggleSidebar, handleClipboardPaste,
    helpOpen, whatsNewOpen, onboardingOpen, docsOpen, previewRequest, redactOpen, passwordRequest, taskCenterOpen, duplicatePending, paletteOpen]);

  const titleKey: Record<NavKey, 'tabConvert' | 'tabPdfToolbox' | 'navDocTools' | 'tabHistory' | 'navAutomation' | 'navSettings'> = {
    convert: 'tabConvert',
    'pdf-toolbox': 'tabPdfToolbox',
    'doc-tools': 'navDocTools',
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

  const handleAddFolder = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      const folder = await window.electronAPI.selectFolder();
      if (!folder) return;
      const scan = await window.electronAPI.scanFolder(folder);
      const { infos, skipped } = await pathsToFileInfos(scan.files);
      const relMap = new Map<string, string>();
      scan.files.forEach((p, i) => relMap.set(p, scan.relativeDirs[i] || ''));
      infos.forEach(info => { info.relativeDir = relMap.get(info.path) || ''; });
      if (skipped.length > 0) toast(t('errUnsupportedDoc'), 'warning');
      if (scan.ignoredCount > 0) toast(t('noticeSkipped', { count: scan.ignoredCount }), 'warning');
      if (scan.truncated) toast(t('noticeTruncated'), 'warning');
      if (infos.length > 0) {
        setActiveNav('convert');
        handleAppendFiles(infos, []);
      }
    } catch (error) {
      console.error('选择文件夹失败:', error);
    }
  }, [handleAppendFiles, t, toast]);

  // v3.3 阶段 1：完整命令注册表（动态最近文件、预设与队列状态随渲染实时更新）
  const paletteCommands = useMemo(() => buildCommandRegistry({
    t,
    resolvedTheme,
    queuePaused: jobSnapshot.paused,
    historyEntries,
    presets,
    recipes: pdfRecipes,
    onRunRecipe: recipe => {
      setRecipeToLoad(recipe.id);
      setPdfSubTab('pipeline');
      setActiveNav('pdf-toolbox');
    },
    onAddFiles: () => { setActiveNav('convert'); void handleAddMore(); },
    onAddFolder: () => void handleAddFolder(),
    onClipboardPaste: () => void handleClipboardPaste(),
    onOpenTaskCenter: openTaskCenter,
    onOpenRedact: () => { setRedactInitialPath(undefined); setRedactOpen(true); },
    onToggleTheme: toggleTheme,
    onOpenHelp: () => setHelpOpen(true),
    onOpenDocs: () => setDocsOpen(true),
    onOpenWhatsNew: () => setWhatsNewOpen(true),
    onToggleSidebar: toggleSidebar,
    onOpenAutomation: () => setActiveNav('automation'),
    onPdfSubTab: tab => { setPdfSubTab(tab); setActiveNav('pdf-toolbox'); },
    onDocToolsTab: tab => { setDocToolsTab(tab); setActiveNav('doc-tools'); },
    onQueuePause: () => void jobActions.pause(),
    onQueueResume: () => void jobActions.resume(),
    onQueueCancelPending: () => void jobActions.cancelPending(),
    onQueueClearFinished: () => void jobActions.clearFinished(),
    onSettingsTab: tab => { setSettingsTab(tab); setActiveNav('settings'); },
    onOpenRecentFile: handleHistoryOpen,
    onApplyPreset: preset => void handlePresetQuickPick(preset)
  }), [t, resolvedTheme, jobSnapshot.paused, historyEntries, presets, pdfRecipes, handleAddMore,
    handleAddFolder, handleClipboardPaste, openTaskCenter, toggleTheme, toggleSidebar, jobActions, handleHistoryOpen, handlePresetQuickPick]);

  // v3.4 阶段 2：命令面板开合时刷新已保存的 PDF Recipe
  useEffect(() => {
    if (!window.electronAPI || !paletteOpen) return;
    window.electronAPI.pdfRecipesList().then(setPdfRecipes).catch(() => {});
  }, [paletteOpen]);

  const handleGlobalAppend = useCallback((infos: FileInfo[], raws: File[]) => {
    setActiveNav('convert');
    handleAppendFiles(infos, raws);
  }, [handleAppendFiles]);

  const handleBusyDrop = useCallback(() => {
    toast(t('globalDropBusy'), 'warning');
  }, [t, toast]);

  const openZipImport = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      const picked = await window.electronAPI.selectZip();
      if (picked) setZipPath(picked);
    } catch (error) {
      console.error('选择压缩包失败:', error);
    }
  }, []);

  const handleZipUseFiles = useCallback((infos: FileInfo[], tempDir: string, repack: boolean, targetFormat: FileFormat) => {
    zipPendingRef.current = { tempDir, repack, sourceZip: zipPath || '' };
    setZipPath(null);
    handleAppendFiles(infos, [], targetFormat);
    setActiveNav('convert');
  }, [handleAppendFiles, zipPath]);

  const handleZipClose = useCallback(() => setZipPath(null), []);

  const cleanupZipPending = useCallback((repackOutputs?: string[]) => {
    const pending = zipPendingRef.current;
    if (!pending) return;
    zipPendingRef.current = null;
    if (repackOutputs && repackOutputs.length > 0 && pending.repack && pending.sourceZip) {
      const dot = pending.sourceZip.lastIndexOf('.');
      const base = dot > 0 ? pending.sourceZip.slice(0, dot) : pending.sourceZip;
      const zipOut = `${base}_converted.zip`;
      void window.electronAPI?.postprocessZip(repackOutputs, zipOut)
        .then(() => toast(t('zipRepackDone'), 'info'))
        .catch(() => toast(t('zipRepackFailed'), 'error'));
    }
    void window.electronAPI?.zipCleanup(pending.tempDir);
  }, [t, toast]);

  // 转换结束（成功/失败/取消）后清理 zip 临时目录并按需重新打包
  useEffect(() => {
    if (state === 'completed' || state === 'batch-completed' || state === 'error') {
      const outputs = [
        ...batchResults.map(item => item.outputPath).filter((p): p is string => !!p),
        ...(result?.outputPath ? [result.outputPath] : [])
      ];
      cleanupZipPending(outputs);
    }
  }, [state, batchResults, result, cleanupZipPending]);

  const handleResetWithZip = useCallback(() => {
    cleanupZipPending();
    handleReset();
  }, [cleanupZipPending, handleReset]);

  const handleClearHistoryWithConfirm = useCallback(() => {
    void confirm(t('dialogConfirmClearHistory'), { title: t('confirmTitle') })
      .then(ok => { if (ok) handleClearHistory(); });
  }, [confirm, handleClearHistory, t]);

  const renderConvertPage = () => (
    <>
      {state === 'idle' && (
        <div className="container">
          <FileDropZone
            onFilesSelected={handleFilesSelected}
            onZipDrop={setZipPath}
            onOpenZip={() => void openZipImport()}
            onOpenUrl={() => setUrlModalOpen(true)}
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
            onPreview={() => result.outputPath && setPreviewRequest({ filePath: result.outputPath!, fileName: 'result', comparePath: files[0]?.path })}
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
            onPreview={(filePath, sourcePath) => setPreviewRequest({ filePath, fileName: 'result', comparePath: sourcePath })}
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
    const tabs: { key: SettingsTab; label: string }[] = [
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

  const showActionBar = activeNav === 'convert' && state === 'files-selected';
  const topbarSubtitle = activeNav === 'convert' && state === 'files-selected'
    ? `${t('selectedFiles')} · ${files.length}`
    : activeNav === 'history' ? t('historyCount', { count: historyEntries.length }) : undefined;

  /** 顶栏只保留当前页最强相关的 1~2 个操作 */
  const renderTopbarActions = () => {
    if (activeNav === 'convert' && state === 'idle' && isElectron) {
      return (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          title={t('redactTitle')}
          onClick={() => { setRedactInitialPath(undefined); setRedactOpen(true); }}
        ><Shield /> {t('redactTitle')}</button>
      );
    }
    if (activeNav === 'convert' && state === 'files-selected') {
      return (
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleAddMore()}>
            <Plus /> {t('addMore')}
          </button>
          {isElectron && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleAddFolder()}>
              <Folder /> {t('addFolder')}
            </button>
          )}
        </>
      );
    }
    if (activeNav === 'history' && historyEntries.length > 0) {
      return (
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleClearHistoryWithConfirm}>
          <Trash /> {t('historyClear')}
        </button>
      );
    }
    return null;
  };

  return (
    <div className="app-shell">
      <GlobalDropOverlay
        busy={state === 'converting'}
        onAppend={handleGlobalAppend}
        onBusyDrop={handleBusyDrop}
        onZipDrop={setZipPath}
      />
      <Sidebar
        activeNav={activeNav}
        onNavChange={setActiveNav}
        themeMode={settings.themeMode}
        resolvedTheme={resolvedTheme}
        onToggleTheme={toggleTheme}
        onOpenHelp={() => setHelpOpen(true)}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={toggleSidebar}
        pendingCount={pendingCount}
        appVersion={appVersion}
        jobSnapshot={jobSnapshot}
        onOpenTaskCenter={openTaskCenter}
      />

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-title">
            <h2>{t(titleKey[activeNav])}</h2>
            {topbarSubtitle && <span className="topbar-subtitle">{topbarSubtitle}</span>}
          </div>
          <div className="topbar-actions">{renderTopbarActions()}</div>
        </header>

        <main className="app-content">
          <React.Suspense fallback={<div className="container" style={{ fontSize: '13px', color: 'var(--text-muted)' }}>…</div>}>
          {activeNav === 'convert' && renderConvertPage()}
          {activeNav === 'pdf-toolbox' && (
            <div className="container">
              <PdfToolboxView
                subTab={pdfSubTab}
                onSubTabChange={setPdfSubTab}
                recipeToLoad={recipeToLoad}
                onRecipeLoaded={() => setRecipeToLoad(undefined)}
              />
            </div>
          )}
          {activeNav === 'doc-tools' && (
            <div className="container">
              <DocToolsView
                tab={docToolsTab}
                onTabChange={setDocToolsTab}
                onOpenProofread={(filePath, fileName, proofreadLines) =>
                  setPreviewRequest({ filePath, fileName, proofreadLines })}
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
                onPreview={(filePath, fileName, comparePath) => setPreviewRequest({ filePath, fileName, comparePath })}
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
                ><Shield /> {t('redactTitle')}</button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleResetWithZip}>
                <Trash /> {t('clearQueue')}
              </button>
              <button type="button" className="btn btn-primary btn-lg" onClick={handleConvert} disabled={files.length === 0}>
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
        <React.Suspense fallback={null}>
          <PreviewModal
            filePath={previewRequest.filePath}
            fileName={previewRequest.fileName}
            comparePath={previewRequest.comparePath}
            proofreadLowConfidenceLines={previewRequest.proofreadLines}
            onClose={() => setPreviewRequest(null)}
          />
        </React.Suspense>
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
        <HelpModal
          outputFormats={outputFormats}
          onOpenDocs={() => { setHelpOpen(false); setDocsOpen(true); }}
          onOpenWhatsNew={() => { setHelpOpen(false); setWhatsNewOpen(true); }}
          onClose={closeHelp}
        />
      )}
      {docsOpen && <DocsModal onClose={() => setDocsOpen(false)} />}
      {whatsNewOpen && <WhatsNewModal version={appVersion} onClose={() => setWhatsNewOpen(false)} />}
      {onboardingOpen && (
        <OnboardingModal
          settings={settings}
          onUpdateSettings={updateSettings}
          onClose={handleOnboardingClose}
        />
      )}
      {zipPath && (
        <ZipImportModal
          zipPath={zipPath}
          outputFormats={outputFormats}
          onUseFiles={handleZipUseFiles}
          onClose={handleZipClose}
        />
      )}
      {urlModalOpen && <UrlConvertModal onClose={() => setUrlModalOpen(false)} />}
      {taskCenterOpen && (
        <TaskCenterDrawer snapshot={jobSnapshot} actions={jobActions} onClose={closeTaskCenter} />
      )}
      {paletteOpen && (
        <CommandPalette
          commands={paletteCommands}
          onClose={closePalette}
        />
      )}
      {duplicatePending && (
        <DuplicateConfirmModal
          checks={duplicatePending.checks}
          onClose={closeDuplicate}
          onViewCenter={() => { closeDuplicate(); openTaskCenter(); }}
          onSkip={dontWarn => resolveDuplicate('skip', dontWarn)}
          onForce={dontWarn => resolveDuplicate('force', dontWarn)}
        />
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
