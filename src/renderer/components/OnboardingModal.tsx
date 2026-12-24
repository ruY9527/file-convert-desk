import React, { useCallback, useRef, useState } from 'react';
import type { AppSettings, Locale, OutputMode, ThemeMode } from '../../types';
import { LOCALES } from '../../i18n';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { Check, X } from './Icons';

interface OnboardingModalProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}

const THEME_OPTIONS: { value: ThemeMode; labelKey: 'themeSystem' | 'themeLight' | 'themeDark' }[] = [
  { value: 'system', labelKey: 'themeSystem' },
  { value: 'light', labelKey: 'themeLight' },
  { value: 'dark', labelKey: 'themeDark' }
];

const OUTPUT_OPTIONS: { value: OutputMode; labelKey: 'outputAppDatas' | 'outputSameDir' | 'outputDownloads' | 'outputDesktop' | 'outputCustom' }[] = [
  { value: 'app-datas', labelKey: 'outputAppDatas' },
  { value: 'same-dir', labelKey: 'outputSameDir' },
  { value: 'downloads', labelKey: 'outputDownloads' },
  { value: 'desktop', labelKey: 'outputDesktop' },
  { value: 'custom', labelKey: 'outputCustom' }
];

/**
 * v3.0 阶段 1：3 步极简首次引导（语言 → 主题 → 默认保存位置）。
 * 仅由主进程判定「全新安装（无 settings.json）且 onboardingCompleted !== true」后挂载；
 * 任何一步选择实时生效，右上角始终可跳过，跳过或完成均写入 onboardingCompleted: true。
 */
const OnboardingModal: React.FC<OnboardingModalProps> = ({ settings, onUpdateSettings, onClose }) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const handleClose = useCallback(() => onClose(), [onClose]);
  useModalA11y(dialogRef, handleClose);

  const chooseLocale = (locale: Locale) => onUpdateSettings({ locale });
  const chooseTheme = (themeMode: ThemeMode) => onUpdateSettings({ themeMode });
  const chooseOutput = async (outputMode: OutputMode) => {
    if (outputMode === 'custom' && window.electronAPI) {
      const dir = await window.electronAPI.selectOutputDir();
      if (!dir) return;
      onUpdateSettings({ outputMode, customOutputDir: dir });
    } else {
      onUpdateSettings({ outputMode });
    }
  };

  const stepTitles = [t('onboardingStep1'), t('onboardingStep2'), t('onboardingStep3')];

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        className="modal onboarding-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('onboardingTitle')}
        tabIndex={-1}
      >
        <div className="modal-header">
          <div>
            <div className="modal-title">{t('onboardingTitle')}</div>
            <div className="onboarding-step-indicator">{t('onboardingStepOf', { current: step + 1 })}</div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('onboardingSkip')} title={t('onboardingSkip')}>
            <X />
          </button>
        </div>

        <div className="onboarding-dots" aria-hidden="true">
          {[0, 1, 2].map(i => <span key={i} className={`onboarding-dot ${i === step ? 'active' : i < step ? 'done' : ''}`} />)}
        </div>

        <div className="modal-body">
          <div className="onboarding-step-title">{stepTitles[step]}</div>
          <div className="onboarding-options">
            {step === 0 && LOCALES.map(opt => (
              <button
                key={opt.value}
                type="button"
                className={`onboarding-option ${settings.locale === opt.value ? 'selected' : ''}`}
                onClick={() => chooseLocale(opt.value)}
              >
                <span>{opt.label}</span>
                {settings.locale === opt.value && <Check />}
              </button>
            ))}
            {step === 1 && THEME_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                className={`onboarding-option ${settings.themeMode === opt.value ? 'selected' : ''}`}
                onClick={() => chooseTheme(opt.value)}
              >
                <span>{t(opt.labelKey)}</span>
                {settings.themeMode === opt.value && <Check />}
              </button>
            ))}
            {step === 2 && OUTPUT_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                className={`onboarding-option ${settings.outputMode === opt.value ? 'selected' : ''}`}
                onClick={() => void chooseOutput(opt.value)}
              >
                <span>{t(opt.labelKey)}</span>
                {settings.outputMode === opt.value && <Check />}
              </button>
            ))}
          </div>
          <div className="onboarding-hint">{t('onboardingPrivacy')}</div>
        </div>

        <div className="modal-actions onboarding-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>{t('onboardingSkip')}</button>
          {step > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStep(s => (s - 1) as 0 | 1 | 2)}>
              {t('onboardingBack')}
            </button>
          )}
          {step < 2 ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep(s => (s + 1) as 0 | 1 | 2)}>
              {t('onboardingNext')}
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              {t('onboardingFinish')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default OnboardingModal;
