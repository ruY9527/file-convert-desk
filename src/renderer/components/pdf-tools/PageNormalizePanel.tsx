import React from 'react';
import { STANDARD_PAGE_SIZES } from '../../../converter/pdf-page-sizes';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

const SIZE_OPTIONS: { value: 'keep' | 'A4' | 'Letter' | 'A3' | 'B5'; label: string }[] = [
  { value: 'keep', label: '' },
  ...(['A4', 'Letter', 'A3', 'B5'] as const).map(size => ({
    value: size,
    label: `${size} (${Math.round(STANDARD_PAGE_SIZES[size][0])}×${Math.round(STANDARD_PAGE_SIZES[size][1])})`
  }))
];

/** v3.5 阶段 1：PDF 页面尺寸统一（A4/Letter/A3/B5）与四边裁切（mm / %） */
const PageNormalizePanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, normalizeFile, setNormalizeFile, normalize, setNormalize, handleNormalize } = ctx;
  const patch = (next: Partial<typeof normalize>) => setNormalize(prev => ({ ...prev, ...next }));
  const setNumber = (key: 'cropTop' | 'cropRight' | 'cropBottom' | 'cropLeft', raw: string) => {
    const num = Number(raw);
    patch({ [key]: Number.isFinite(num) && num >= 0 ? num : 0 } as Partial<typeof normalize>);
  };
  return (
    <ToolPanelShell
      title={t('pdfNormalizeTab')}
      desc={t('toolDescNormalize')}
      actions={(
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !normalizeFile}
          onClick={() => void handleNormalize()}
        >
          {t('pdfNormalizeRun')}
        </button>
      )}
    >
      <FilePickerRow
        t={t}
        file={normalizeFile}
        onPick={async () => setNormalizeFile((await pickPdfs(false))[0] || '')}
        onClear={() => setNormalizeFile('')}
      />
      <div className="tool-field-row">
        <label className="inline-field">
          {t('pdfNormalizeSizeLabel')}
          <select
            className="select select-sm"
            style={{ width: 'auto' }}
            value={normalize.targetSize}
            onChange={e => patch({ targetSize: e.target.value as typeof normalize.targetSize })}
          >
            {SIZE_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {option.value === 'keep' ? t('pdfNormalizeSizeKeep') : option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-field">
          <input
            type="checkbox"
            checked={normalize.cropEnabled}
            onChange={e => patch({ cropEnabled: e.target.checked })}
          />
          {t('pdfNormalizeCropEnable')}
        </label>
      </div>
      {normalize.targetSize !== 'keep' && (
        <label className="inline-field">
          <input
            type="checkbox"
            checked={normalize.autoOrientation}
            onChange={e => patch({ autoOrientation: e.target.checked })}
          />
          {t('pdfNormalizeAutoOrientation')}
        </label>
      )}
      {normalize.cropEnabled && (
        <>
          <div className="tool-field-row">
            <label className="inline-field">
              {t('pdfNormalizeCropUnitLabel')}
              <select
                className="select select-sm"
                style={{ width: 'auto' }}
                value={normalize.cropUnit}
                onChange={e => patch({ cropUnit: e.target.value as 'mm' | 'percent' })}
              >
                <option value="mm">{t('pdfNormalizeCropMm')}</option>
                <option value="percent">{t('pdfNormalizeCropPercent')}</option>
              </select>
            </label>
            {([['cropTop', 'pdfNormalizeCropTop'], ['cropBottom', 'pdfNormalizeCropBottom']] as const).map(([key, label]) => (
              <label key={key} className="inline-field">
                {t(label)}
                <input
                  className="input input-sm"
                  style={{ width: 76 }}
                  type="number"
                  min={0}
                  step="0.5"
                  value={normalize[key]}
                  onChange={e => setNumber(key, e.target.value)}
                />
              </label>
            ))}
          </div>
          <div className="tool-field-row">
            {([['cropLeft', 'pdfNormalizeCropLeft'], ['cropRight', 'pdfNormalizeCropRight']] as const).map(([key, label]) => (
              <label key={key} className="inline-field">
                {t(label)}
                <input
                  className="input input-sm"
                  style={{ width: 76 }}
                  type="number"
                  min={0}
                  step="0.5"
                  value={normalize[key]}
                  onChange={e => setNumber(key, e.target.value)}
                />
              </label>
            ))}
            <label className="inline-field">
              {t('pdfNormalizeApplyToLabel')}
              <select
                className="select select-sm"
                style={{ width: 'auto' }}
                value={normalize.applyTo}
                onChange={e => patch({ applyTo: e.target.value as typeof normalize.applyTo })}
              >
                <option value="all">{t('pdfNormalizeApplyAll')}</option>
                <option value="odd">{t('pdfNormalizeApplyOdd')}</option>
                <option value="even">{t('pdfNormalizeApplyEven')}</option>
                <option value="ranges">{t('pdfNormalizeApplyRanges')}</option>
              </select>
            </label>
          </div>
          {normalize.applyTo === 'ranges' && (
            <label className="inline-field">
              {t('pdfRangeLabel')}
              <input
                className="input input-sm"
                style={{ width: 180 }}
                value={normalize.pageRanges}
                onChange={e => patch({ pageRanges: e.target.value })}
                placeholder="1-3, 5"
              />
            </label>
          )}
        </>
      )}
      <div className="tool-panel-desc">{t('pdfNormalizeHint')}</div>
    </ToolPanelShell>
  );
};

export default PageNormalizePanel;
