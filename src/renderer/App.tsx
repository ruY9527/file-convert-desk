import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DuplicateCheckResult } from '../main/duplicate-check';
import type { ConversionPreset, FileFormat, FileInfo, HistoryEntry } from '../types';
import GlobalDropOverlay from './components/GlobalDropOverlay';
import { useToast, ToastProvider } from './components/ToastProvider';
import { useDialogs, DialogProvider } from './components/DialogProvider';
import Sidebar, { NavKey, NAV_ORDER } from './components/Sidebar';
import { buildCommandRegistry, SettingsTabKey } from './components/command-registry';
import type { SubTab } from './components/pdf-tools/types';
import type { DocToolsTab } from './components/DocToolsView';
import type { FileDuplicateBadge } from './components/FileList';
import { Plus, Folder, Shield, Trash } from './components/Icons';
import { I18nProvider, useTranslation } from '../i18n/I18nProvider';
import { useConversion } from './hooks/useConversion';
import { useJobQueue } from './hooks/useJobQueue';
import { pathsToFileInfos } from './utils/file';
import MainContent, { type PreviewRequest } from './components/MainContent';
import AppModals from './components/AppModals';
import { SendToProvider } from './components/SendToMenu';
import type { SendToAction } from './utils/send-to';
import { getEffectiveShortcuts, matchesShortcutEvent } from './utils/shortcuts';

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
  /** v3.7 阶段 3：跨工具「继续处理」一次性预填路径（消费即清空） */
  const [pendingInput, setPendingInput] = useState<{ path: string; role?: 'left' | 'right' } | null>(null);
  const [docToolsTab, setDocToolsTab] = useState<DocToolsTab>('diff');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  const [appVersion, setAppVersion] = useState<string>(__APP_VERSION__);
  const [previewRequest, setPreviewRequest] = useState<PreviewRequest | null>(null);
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
      const progressValue = activeByKey.get(k);
      if (progressValue !== undefined) {
        badges[file.path] = { kind: 'active', progress: progressValue };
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

  // v4.3 全局快捷键：动态读取 settings.customShortcuts，无自定义时回退默认映射
  useEffect(() => {
    const shortcuts = getEffectiveShortcuts(settings.customShortcuts);
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      if (matchesShortcutEvent(event, shortcuts.commandPalette)) {
        event.preventDefault();
        setPaletteOpen(open => !open);
        return;
      }
      const modalOpen = helpOpen || whatsNewOpen || onboardingOpen || docsOpen || previewRequest !== null || redactOpen || !!passwordRequest || taskCenterOpen || duplicatePending !== null || paletteOpen;
      if (matchesShortcutEvent(event, shortcuts.pasteClipboard) && !modalOpen) {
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
      if (!modalOpen) {
        if (modifier && !event.altKey && /^[1-6]$/.test(event.key)) {
          event.preventDefault();
          setActiveNav(NAV_ORDER[Number(event.key) - 1]);
          return;
        }
        if (matchesShortcutEvent(event, shortcuts.openSettings)) {
          event.preventDefault();
          setActiveNav('settings');
          return;
        }
        if (matchesShortcutEvent(event, shortcuts.toggleSidebar)) {
          event.preventDefault();
          toggleSidebar();
          return;
        }
        if (matchesShortcutEvent(event, shortcuts.addFiles)) {
          event.preventDefault();
          setActiveNav('convert');
          void handleAddMore();
          return;
        }
        if (matchesShortcutEvent(event, shortcuts.startConvert)) {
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
  }, [state, activeNav, settings.customShortcuts, handleAddMore, handleConvert, handlePasswordCancel, toggleSidebar, handleClipboardPaste,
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
    customShortcuts: settings.customShortcuts,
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

  // v3.7 阶段 3：工作流接力——按动作目标跳转并把输出路径一次性预填给目标工具
  const handleSendTo = useCallback((action: SendToAction, filePath: string) => {
    const target = action.target;
    if (target.nav === 'convert') {
      void (async () => {
        try {
          const info = window.electronAPI ? await window.electronAPI.getFileInfo(filePath) : null;
          if (info) {
            handleAppendFiles([info], []);
          } else {
            const fallback = await pathsToFileInfos([filePath]);
            if (fallback.infos.length > 0) handleAppendFiles(fallback.infos, []);
          }
        } catch {
          // 文件已失效时仅切换页面
        }
        setActiveNav('convert');
      })();
      return;
    }
    setPendingInput({
      path: filePath,
      role: action.role === 'left' || action.role === 'right' ? action.role : undefined
    });
    if (target.nav === 'pdf-toolbox') {
      setPdfSubTab(target.subTab as SubTab);
      setActiveNav('pdf-toolbox');
    } else {
      setDocToolsTab(target.docTab as DocToolsTab);
      setActiveNav('doc-tools');
    }
  }, [handleAppendFiles]);

  const consumePendingInput = useCallback(() => setPendingInput(null), []);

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

  const handleRedactUseAsInput = useCallback(async (outputPath: string) => {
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
  }, [handleFilesSelected]);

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
    <SendToProvider value={handleSendTo}>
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

        <MainContent
          conversion={conversion}
          activeNav={activeNav}
          setActiveNav={setActiveNav}
          settingsTab={settingsTab}
          setSettingsTab={setSettingsTab}
          pdfSubTab={pdfSubTab}
          setPdfSubTab={setPdfSubTab}
          docToolsTab={docToolsTab}
          setDocToolsTab={setDocToolsTab}
          recipeToLoad={recipeToLoad}
          onRecipeLoaded={() => setRecipeToLoad(undefined)}
          fileBadges={fileBadges}
          isElectron={isElectron}
          settingsProps={settingsProps}
          handlePresetQuickPick={handlePresetQuickPick}
          handleHistoryOpen={handleHistoryOpen}
          onPreviewRequest={setPreviewRequest}
          onOpenZip={() => void openZipImport()}
          onZipDrop={setZipPath}
          onOpenUrl={() => setUrlModalOpen(true)}
          handleClipboardPaste={handleClipboardPaste}
          handleResetWithZip={handleResetWithZip}
          openTaskCenter={openTaskCenter}
          pendingInput={pendingInput}
          onConsumePendingInput={consumePendingInput}
        />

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

      <AppModals
        conversion={conversion}
        jobSnapshot={jobSnapshot}
        jobActions={jobActions}
        previewRequest={previewRequest}
        onClosePreview={() => setPreviewRequest(null)}
        redactOpen={redactOpen}
        redactInitialPath={redactInitialPath}
        onCloseRedact={() => setRedactOpen(false)}
        onRedactUseAsInput={handleRedactUseAsInput}
        helpOpen={helpOpen}
        onCloseHelp={closeHelp}
        onOpenDocsFromHelp={() => { setHelpOpen(false); setDocsOpen(true); }}
        onOpenWhatsNewFromHelp={() => { setHelpOpen(false); setWhatsNewOpen(true); }}
        outputFormats={outputFormats}
        docsOpen={docsOpen}
        onCloseDocs={() => setDocsOpen(false)}
        whatsNewOpen={whatsNewOpen}
        appVersion={appVersion}
        onCloseWhatsNew={() => setWhatsNewOpen(false)}
        onboardingOpen={onboardingOpen}
        onCloseOnboarding={handleOnboardingClose}
        zipPath={zipPath}
        onZipUseFiles={handleZipUseFiles}
        onCloseZip={handleZipClose}
        urlModalOpen={urlModalOpen}
        onCloseUrl={() => setUrlModalOpen(false)}
        taskCenterOpen={taskCenterOpen}
        onCloseTaskCenter={closeTaskCenter}
        paletteOpen={paletteOpen}
        paletteCommands={paletteCommands}
        onClosePalette={closePalette}
        onViewTaskCenterFromDuplicate={openTaskCenter}
      />
    </div>
    </SendToProvider>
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
