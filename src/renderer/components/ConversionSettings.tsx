import React, { useCallback, useEffect, useRef } from 'react';
import { AppSettings, ConversionPreset, SystemPaths } from '../../types';
import { renderFilenameTemplate } from '../../converter/filename-template';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import { LOCALES } from '../../i18n';
import PresetSelector from './PresetSelector';
import AiSettingsPanel from './AiSettingsPanel';
import SystemIntegrationPanel from './SystemIntegrationPanel';

export type SettingsSection = 'general' | 'output' | 'presets-ai' | 'compact';

interface ConversionSettingsProps {
  settings: AppSettings;
  systemPaths: SystemPaths;
  presets: ConversionPreset[];
  targetFormat: string;
  section?: SettingsSection;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  onApplyPreset: (preset: ConversionPreset) => void;
  onSavePreset: (name: string) => void;
  onRenamePreset: (id: string, name: string) => void;
  onDeletePreset: (id: string) => void;
  onExportPresets: () => void;
  onImportPresets: () => void;
  onOpenAllSettings?: () => void;
}

const OUTPUT_MODE_KEYS: { value: AppSettings['outputMode']; key: 'outputAppDatas' | 'outputSameDir' | 'outputDownloads' | 'outputDesktop' | 'outputCustom' }[] = [
  { value: 'app-datas', key: 'outputAppDatas' },
  { value: 'same-dir', key: 'outputSameDir' },
  { value: 'downloads', key: 'outputDownloads' },
  { value: 'desktop', key: 'outputDesktop' },
  { value: 'custom', key: 'outputCustom' }
];

const CONFLICT_KEYS: { value: AppSettings['conflictStrategy']; key: 'conflictAutoNumber' | 'conflictSuffix' | 'conflictConfirm' }[] = [
  { value: 'auto-number', key: 'conflictAutoNumber' },
  { value: 'suffix-converted', key: 'conflictSuffix' },
  { value: 'overwrite-confirm', key: 'conflictConfirm' }
];

const THEME_KEYS: { value: AppSettings['pdfTheme']; key: 'themeClean' | 'themeAcademic' | 'themeDarkCode' }[] = [
  { value: 'clean', key: 'themeClean' },
  { value: 'academic', key: 'themeAcademic' },
  { value: 'dark-code', key: 'themeDarkCode' }
];

const optionClass = (active: boolean): string => `settings-option ${active ? 'selected' : ''}`;

/** v2.6 阶段 4：桌面端经典「左标题与说明 / 右控件」对齐行 */
const SettingsRow: React.FC<{ title: string; desc?: string; children: React.ReactNode }> = ({ title, desc, children }) => (
  <div className="settings-row">
    <div className="settings-row-label">
      <div className="settings-row-title">{title}</div>
      {desc && <div className="settings-row-desc">{desc}</div>}
    </div>
    <div className="settings-row-control">{children}</div>
  </div>
);

const ConversionSettings: React.FC<ConversionSettingsProps> = ({
  settings,
  systemPaths,
  presets,
  targetFormat,
  section,
  onSettingsChange,
  onApplyPreset,
  onSavePreset,
  onRenamePreset,
  onDeletePreset,
  onExportPresets,
  onImportPresets,
  onOpenAllSettings
}) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const isElectron = !!window.electronAPI;
  // 未指定 section 时保持全量渲染（兼容旧调用）
  const show = (target: SettingsSection): boolean => !section || section === target;
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (savedTimer.current) clearTimeout(savedTimer.current);
  }, []);

  /** 轻量静默反馈：合并短时间内的连续改动，避免输入时 Toast 刷屏 */
  const change = useCallback((patch: Partial<AppSettings>) => {
    onSettingsChange(patch);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => toast(t('settingsSaved'), 'success'), 700);
  }, [onSettingsChange, t, toast]);

  /** datas 目录不可写时平滑降级 downloads，并给出温和提示 */
  const outputFallback = settings.outputMode === 'app-datas' && systemPaths.appDatasWritable === false;
  const effectiveOutputPath = (() => {
    if (!isElectron) return '';
    switch (settings.outputMode) {
      case 'app-datas': return outputFallback ? systemPaths.downloads : systemPaths.appDatas;
      case 'same-dir': return '';
      case 'desktop': return systemPaths.desktop || '';
      case 'custom': return settings.customOutputDir || '';
      default: return systemPaths.downloads || '';
    }
  })();

  const chooseCustomDir = async () => {
    if (!window.electronAPI) {
      toast(t('noticeBrowserDownload'), 'info');
      return;
    }
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) change({ customOutputDir: dir, outputMode: 'custom' });
  };

  const presetSection = (
    <PresetSelector
      presets={presets}
      settings={settings}
      targetFormat={targetFormat}
      onApplyPreset={onApplyPreset}
      onSavePreset={onSavePreset}
      onRenamePreset={onRenamePreset}
      onDeletePreset={onDeletePreset}
      onExportPresets={onExportPresets}
      onImportPresets={onImportPresets}
    />
  );

  return (
    <div className={`card ${section === 'compact' ? 'settings-compact' : ''}`}>
      {!section && <h3 style={{ marginBottom: '12px' }}>{t('settingsTitle')}</h3>}

      {(show('compact') || show('presets-ai')) && presetSection}

      {show('general') && (
        <>
          <SettingsRow title={t('languageTitle')}>
            <div className="settings-group">
              {LOCALES.map(item => (
                <button
                  key={item.value}
                  type="button"
                  className={optionClass(settings.locale === item.value)}
                  onClick={() => change({ locale: item.value })}
                >{item.label}</button>
              ))}
            </div>
          </SettingsRow>

          <SettingsRow title={t('themeModeTitle')} desc={t('themeModeHint')}>
            <div className="settings-group">
              {(['system', 'light', 'dark'] as const).map(mode => (
                <button
                  key={mode}
                  type="button"
                  className={optionClass(settings.themeMode === mode)}
                  onClick={() => change({ themeMode: mode })}
                >
                  {t(mode === 'system' ? 'themeSystem' : mode === 'light' ? 'themeLight' : 'themeDark')}
                </button>
              ))}
            </div>
          </SettingsRow>

          <SettingsRow title={t('concurrencyTitle')} desc={t('concurrencyHint')}>
            <div className="settings-group">
              {([1, 2, 4] as const).map(value => (
                <button
                  key={value}
                  type="button"
                  className={optionClass(settings.concurrency === value)}
                  onClick={() => change({ concurrency: value })}
                >
                  {t(value === 1 ? 'concurrencyLow' : value === 2 ? 'concurrencyStandard' : 'concurrencyHigh')}
                </button>
              ))}
            </div>
          </SettingsRow>

          <SettingsRow title={t('warnDuplicateCompletedTitle')} desc={t('warnDuplicateCompletedHint')}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
              <input
                type="checkbox"
                checked={settings.warnDuplicateCompleted !== false}
                onChange={e => change({ warnDuplicateCompleted: e.target.checked })}
              />
              {t('warnDuplicateCompletedTitle')}
            </label>
          </SettingsRow>

          <SettingsRow title={t('notifyEnableTitle')} desc={t('notifyEnableHint')}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
              <input
                type="checkbox"
                checked={settings.notifyOnBatchComplete !== false}
                onChange={e => change({ notifyOnBatchComplete: e.target.checked })}
              />
              {t('notifyEnableTitle')}
            </label>
          </SettingsRow>

          {isElectron && (
            <SystemIntegrationPanel settings={settings} onSettingsChange={change} standalone mode="integration" />
          )}
        </>
      )}

      {(show('compact') || show('output')) && (
        <SettingsRow title={t('saveLocation')}>
          <div className="settings-group">
            {OUTPUT_MODE_KEYS.map(mode => (
              <button
                key={mode.value}
                type="button"
                className={optionClass(settings.outputMode === mode.value)}
                onClick={() => change({ outputMode: mode.value })}
              >
                {t(mode.key)}
              </button>
            ))}
          </div>
          {effectiveOutputPath && (
            <div className="path-chip" title={effectiveOutputPath}>
              <span className="path-chip-label">{t('currentPathLabel')}</span>
              <code className="path-chip-value">{effectiveOutputPath}</code>
              <button
                type="button"
                className="btn btn-secondary btn-sm path-chip-open"
                onClick={() => window.electronAPI?.openFolder(effectiveOutputPath)}
              >{t('openShort')}</button>
            </div>
          )}
          {outputFallback && <div className="settings-row-note">{t('outputAppDatasFallbackHint')}</div>}
          {settings.outputMode === 'custom' && (
            <div className="settings-row-inline">
              <input
                className="input"
                type="text"
                value={settings.customOutputDir}
                onChange={e => change({ customOutputDir: e.target.value })}
                placeholder={t('chooseFolder')}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={chooseCustomDir}>
                {t('chooseFolder')}
              </button>
            </div>
          )}
        </SettingsRow>
      )}

      {(show('compact') || show('output')) && (
        <>
          <SettingsRow title={t('conflictTitle')} desc={t('conflictHint')}>
            <select
              className="select"
              value={settings.conflictStrategy}
              onChange={e => change({ conflictStrategy: e.target.value as AppSettings['conflictStrategy'] })}
            >
              {CONFLICT_KEYS.map(item => (
                <option key={item.value} value={item.value}>{t(item.key)}</option>
              ))}
            </select>
          </SettingsRow>

          <SettingsRow
            title={t('filenameTemplateTitle')}
            desc={`${t('filenameTemplateHint')} · ${t('filenameTemplatePreview')}：${renderFilenameTemplate(
              settings.filenameTemplate || '{name}',
              { name: 'report', target: targetFormat, index: 1, date: new Date('2026-12-23') }
            )}.${targetFormat}`}
          >
            <input
              className="input"
              type="text"
              value={settings.filenameTemplate || ''}
              onChange={e => change({ filenameTemplate: e.target.value })}
              placeholder="{name}_{index:03d}"
            />
          </SettingsRow>
        </>
      )}

      {section === 'compact' && onOpenAllSettings && (
        <button type="button" className="btn btn-secondary btn-sm settings-more-btn" onClick={onOpenAllSettings}>
          {t('advancedSettings')} →
        </button>
      )}

      {show('output') && (
        <>
          <SettingsRow title={t('folderOutputModeTitle')}>
            <div className="settings-group">
              {(['flat', 'preserve'] as const).map(mode => (
                <button
                  key={mode}
                  type="button"
                  className={optionClass(settings.folderOutputMode === mode)}
                  onClick={() => change({ folderOutputMode: mode })}
                >{t(mode === 'flat' ? 'folderOutputFlat' : 'folderOutputPreserve')}</button>
              ))}
            </div>
          </SettingsRow>

          <details>
            <summary style={{ cursor: 'pointer', fontSize: '13px', color: 'var(--text-secondary)', padding: '12px 0' }}>
              {t('advancedSettings')}
            </summary>

            <div>
              <SettingsRow title={t('pageSizeTitle')}>
                <div className="settings-group">
                  {(['A4', 'Letter'] as const).map(size => (
                    <button
                      key={size}
                      type="button"
                      className={optionClass(settings.pageSize === size)}
                      onClick={() => change({ pageSize: size })}
                    >{size}</button>
                  ))}
                </div>
              </SettingsRow>

              <SettingsRow title={t('orientationTitle')} desc={t('orientationHint')}>
                <div className="settings-group">
                  {(['portrait', 'landscape'] as const).map(orientation => (
                    <button
                      key={orientation}
                      type="button"
                      className={optionClass(settings.defaultOrientation === orientation)}
                      onClick={() => change({ defaultOrientation: orientation })}
                    >{t(orientation === 'portrait' ? 'orientationPortrait' : 'orientationLandscape')}</button>
                  ))}
                </div>
              </SettingsRow>

              <SettingsRow title={t('marginsTitle')}>
                <div className="settings-group">
                  {(['narrow', 'normal', 'wide'] as const).map(m => (
                    <button
                      key={m}
                      type="button"
                      className={optionClass(settings.margins === m)}
                      onClick={() => change({ margins: m })}
                    >{t(m === 'narrow' ? 'marginNarrow' : m === 'normal' ? 'marginNormal' : 'marginWide')}</button>
                  ))}
                </div>
              </SettingsRow>

              <SettingsRow title={t('themeTitle')} desc={t('themeHint')}>
                <div className="settings-group">
                  {THEME_KEYS.map(item => (
                    <button
                      key={item.value}
                      type="button"
                      className={optionClass(settings.pdfTheme === item.value)}
                      onClick={() => change({ pdfTheme: item.value })}
                    >{t(item.key)}</button>
                  ))}
                </div>
              </SettingsRow>

              <SettingsRow title={t('printHeaderFooterTitle')}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input type="checkbox" checked={settings.pdfHeaderFooter.enabled}
                      onChange={e => change({ pdfHeaderFooter: { ...settings.pdfHeaderFooter, enabled: e.target.checked } })} />
                    {t('printHeaderFooterEnable')}
                  </label>
                  {settings.pdfHeaderFooter.enabled && (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '8px' }}>
                        <label style={{ fontSize: '12px' }}>{t('printHeaderText')}
                          <input className="input" type="text" value={settings.pdfHeaderFooter.headerText || ''}
                            onChange={e => change({ pdfHeaderFooter: { ...settings.pdfHeaderFooter, headerText: e.target.value } })}
                            placeholder="{title} / {date}"
                            style={{ marginTop: '4px' }} />
                        </label>
                        <label style={{ fontSize: '12px' }}>{t('printFooterText')}
                          <input className="input" type="text" value={settings.pdfHeaderFooter.footerText || ''}
                            onChange={e => change({ pdfHeaderFooter: { ...settings.pdfHeaderFooter, footerText: e.target.value } })}
                            placeholder="{date}"
                            style={{ marginTop: '4px' }} />
                        </label>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <input type="checkbox" checked={settings.pdfHeaderFooter.showPageNumbers === true}
                            onChange={e => change({ pdfHeaderFooter: { ...settings.pdfHeaderFooter, showPageNumbers: e.target.checked } })} />
                          {t('printShowPageNumbers')}
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <input type="checkbox" checked={settings.pdfHeaderFooter.hideOnFirstPage === true}
                            onChange={e => change({ pdfHeaderFooter: { ...settings.pdfHeaderFooter, hideOnFirstPage: e.target.checked } })} />
                          {t('printHideOnFirstPage')}
                        </label>
                      </div>
                    </>
                  )}
                </div>
              </SettingsRow>

              <SettingsRow title={t('customCssTitle')} desc={t('customCssHint')}>
                <textarea className="textarea" value={settings.customCss || ''} rows={3}
                  onChange={e => change({ customCss: e.target.value })}
                  placeholder="body { font-size: 12pt; }" />
              </SettingsRow>

              <SettingsRow title={t('docxStyleTitle')} desc={t('docxStyleHint')}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
                  <label style={{ fontSize: '12px' }}>{t('docxFontFamily')}
                    <select className="select" value={settings.docxStyle.fontFamily || ''}
                      onChange={e => change({ docxStyle: { ...settings.docxStyle, fontFamily: e.target.value } })}
                      style={{ marginTop: '4px' }}>
                      <option value="">{t('docxFontDefault')}</option>
                      <option value="Microsoft YaHei">微软雅黑</option>
                      <option value="SimSun">宋体</option>
                      <option value="SimHei">黑体</option>
                    </select>
                  </label>
                  <label style={{ fontSize: '12px' }}>{t('docxFontSize')}
                    <input className="input" type="number" min={8} max={36} value={settings.docxStyle.fontSize || 11}
                      onChange={e => change({ docxStyle: { ...settings.docxStyle, fontSize: Number(e.target.value) } })}
                      style={{ marginTop: '4px' }} />
                  </label>
                  <label style={{ fontSize: '12px' }}>{t('docxLineSpacing')}
                    <select className="select" value={settings.docxStyle.lineSpacing || 1.5}
                      onChange={e => change({ docxStyle: { ...settings.docxStyle, lineSpacing: Number(e.target.value) } })}
                      style={{ marginTop: '4px' }}>
                      {[1, 1.25, 1.5, 2].map(v => <option key={v} value={v}>{v}x</option>)}
                    </select>
                  </label>
                  <label style={{ fontSize: '12px' }}>{t('docxFirstLineIndent')}
                    <input className="input" type="number" min={0} max={6} value={settings.docxStyle.firstLineIndentChars || 0}
                      onChange={e => change({ docxStyle: { ...settings.docxStyle, firstLineIndentChars: Number(e.target.value) } })}
                      style={{ marginTop: '4px' }} />
                  </label>
                </div>
              </SettingsRow>

              <SettingsRow title={t('postprocessTitle')}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input type="checkbox" checked={settings.mergeOutputToSinglePdf}
                      onChange={e => change({ mergeOutputToSinglePdf: e.target.checked })} />
                    {t('postprocessMergePdf')}
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input type="checkbox" checked={settings.zipOutputs}
                      onChange={e => change({ zipOutputs: e.target.checked })} />
                    {t('postprocessZip')}
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input type="checkbox" checked={settings.openOutputDirAfterDone}
                      onChange={e => change({ openOutputDirAfterDone: e.target.checked })} />
                    {t('postprocessOpenDir')}
                  </label>
                </div>
              </SettingsRow>
            </div>
          </details>
        </>
      )}

      {show('presets-ai') && isElectron && (
        <AiSettingsPanel settings={settings} onSettingsChange={change} standalone />
      )}
    </div>
  );
};

export default ConversionSettings;
