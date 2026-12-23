/**
 * 历史与预设领域 IPC：历史收藏/标签/备注/导出、本地统计、预设 CRUD/导入导出。
 */
import { app, dialog, ipcMain, SaveDialogOptions, OpenDialogOptions } from 'electron';
import * as fs from 'fs';
import { ConversionPreset, HistoryEntry } from '../../types';
import { addHistory, clearHistory, exportHistory, loadHistory, removeHistory, updateHistoryMeta } from '../history-store';
import { readLocalStats, LocalStats } from '../local-stats';
import { deletePreset, exportPresets, importPresets, listPresets, renamePreset, savePreset, PresetImportResult } from '../preset-store';
import { IpcContext } from './context';

export function registerHistoryPresetIpc(ctx: IpcContext): void {
  ipcMain.handle('get-history', async (): Promise<HistoryEntry[]> => {
    return loadHistory(app.getPath('userData'));
  });

  /** 首页快捷工作台：纯本地统计（零网络请求、零遥测） */
  ipcMain.handle('get-local-stats', async (): Promise<LocalStats> => {
    return readLocalStats(app.getPath('userData'));
  });

  ipcMain.handle('add-history', async (_event, entry: HistoryEntry): Promise<HistoryEntry[]> => {
    return addHistory(app.getPath('userData'), entry);
  });

  ipcMain.handle('remove-history', async (_event, id: string): Promise<HistoryEntry[]> => {
    return removeHistory(app.getPath('userData'), id);
  });

  ipcMain.handle('clear-history', async (): Promise<HistoryEntry[]> => {
    return clearHistory(app.getPath('userData'));
  });

  ipcMain.handle('update-history-meta', async (
    _event, id: string, patch: { starred?: boolean; tags?: string[]; note?: string }
  ): Promise<HistoryEntry[]> => {
    return updateHistoryMeta(app.getPath('userData'), id, patch);
  });

  ipcMain.handle('export-history', async (
    _event, format: 'csv' | 'json'
  ): Promise<string | undefined> => {
    const { content } = exportHistory(app.getPath('userData'), format);
    const ext = format === 'csv' ? 'csv' : 'json';
    const options: SaveDialogOptions = {
      title: ctx.t('historyExport'),
      defaultPath: `conversion-history.${ext}`,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showSaveDialog(ctx.getMainWindow()!, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return undefined;
    fs.writeFileSync(result.filePath, content, 'utf-8');
    return result.filePath;
  });

  ipcMain.handle('get-presets', async (): Promise<ConversionPreset[]> => {
    return listPresets(app.getPath('userData'));
  });

  ipcMain.handle('save-preset', async (_event, data: unknown): Promise<ConversionPreset[]> => {
    return savePreset(app.getPath('userData'), data);
  });

  ipcMain.handle('rename-preset', async (_event, id: string, name: string): Promise<ConversionPreset[]> => {
    return renamePreset(app.getPath('userData'), id, name);
  });

  ipcMain.handle('delete-preset', async (_event, id: string): Promise<ConversionPreset[]> => {
    return deletePreset(app.getPath('userData'), id);
  });

  ipcMain.handle('export-presets', async (): Promise<string | undefined> => {
    const options: SaveDialogOptions = {
      title: ctx.t('dialogExportPresets'),
      defaultPath: 'presets.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showSaveDialog(ctx.getMainWindow()!, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return undefined;
    fs.writeFileSync(result.filePath, exportPresets(app.getPath('userData')), 'utf-8');
    return result.filePath;
  });

  ipcMain.handle('import-presets', async (): Promise<PresetImportResult & { presets: ConversionPreset[] } | undefined> => {
    const options: OpenDialogOptions = {
      title: ctx.t('presetImport'),
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    };
    const result = ctx.getMainWindow()
      ? await dialog.showOpenDialog(ctx.getMainWindow()!, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return undefined;
    const json = fs.readFileSync(result.filePaths[0], 'utf-8');
    return importPresets(app.getPath('userData'), json);
  });
}
