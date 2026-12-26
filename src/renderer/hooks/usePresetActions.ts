import { useCallback, Dispatch, SetStateAction } from 'react';
import { AppSettings, ConversionPreset, DEFAULT_SETTINGS, FileFormat } from '../../types';
import { translate } from '../../i18n';

interface UsePresetActionsParams {
  settings: AppSettings;
  targetFormat: FileFormat;
  setPresets: Dispatch<SetStateAction<ConversionPreset[]>>;
  setFileSettings: Dispatch<SetStateAction<{ targetFormat: FileFormat; outputPath?: string }[]>>;
  updateSettings: (patch: Partial<AppSettings>) => void;
  t: (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => string;
  toast: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

/** v5.3 阶段 1：从 useConversion.ts 拆出的转换预设管理子 Hook */
export function usePresetActions({
  settings,
  targetFormat,
  setPresets,
  setFileSettings,
  updateSettings,
  t,
  toast
}: UsePresetActionsParams) {
  const refreshPresets = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      setPresets(await window.electronAPI.getPresets());
    } catch (err) {
      console.error('刷新预设失败:', err);
    }
  }, [setPresets]);

  const handleApplyPreset = useCallback((preset: ConversionPreset) => {
    updateSettings({
      lastTargetFormat: preset.targetFormat,
      ...Object.fromEntries(
        Object.entries(preset.options).filter(([key]) => key in DEFAULT_SETTINGS)
      )
    });
    setFileSettings(prev => prev.map(setting => ({ ...setting, targetFormat: preset.targetFormat })));
  }, [updateSettings, setFileSettings]);

  const handleSavePreset = useCallback(async (name: string) => {
    if (!window.electronAPI) return;
    try {
      await window.electronAPI.savePreset({
        name,
        targetFormat,
        options: {
          pageSize: settings.pageSize,
          pageOrientation: settings.defaultOrientation,
          margins: settings.margins,
          pdfTheme: settings.pdfTheme,
          conflictStrategy: settings.conflictStrategy,
          imageExportMode: settings.imageExportMode
        }
      });
      await refreshPresets();
      toast(t('presetSaved'), 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : t('statusError'), 'error');
    }
  }, [targetFormat, settings, refreshPresets, t, toast]);

  const handleRenamePreset = useCallback(async (id: string, name: string) => {
    if (!window.electronAPI) return;
    try {
      await window.electronAPI.renamePreset(id, name);
      await refreshPresets();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('statusError'), 'error');
    }
  }, [refreshPresets, t, toast]);

  const handleDeletePreset = useCallback(async (id: string) => {
    if (!window.electronAPI) return;
    try {
      await window.electronAPI.deletePreset(id);
      await refreshPresets();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('statusError'), 'error');
    }
  }, [refreshPresets, t, toast]);

  const handleExportPresets = useCallback(async () => {
    if (!window.electronAPI) return;
    await window.electronAPI.exportPresets();
  }, []);

  const handleImportPresets = useCallback(async () => {
    if (!window.electronAPI) return;
    const imported = await window.electronAPI.importPresets();
    if (!imported) return;
    await refreshPresets();
    const notices = [t('presetImported', { count: imported.imported.length })];
    if (imported.invalid > 0) notices.push(t('presetInvalid', { count: imported.invalid }));
    toast(notices.join('\n'), 'info');
  }, [refreshPresets, t, toast]);

  return {
    handleApplyPreset,
    handleSavePreset,
    handleRenamePreset,
    handleDeletePreset,
    handleExportPresets,
    handleImportPresets
  };
}
