import React, { createContext, useContext, useMemo } from 'react';
import type { Locale } from '../types';
import { Translator, translate } from './index';

interface I18nContextValue {
  locale: Locale;
  t: Translator;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-CN',
  t: (key, params) => translate('zh-CN', key, params)
});

export const I18nProvider: React.FC<{
  locale: Locale;
  children: React.ReactNode;
}> = ({ locale, children }) => {
  const value = useMemo<I18nContextValue>(() => ({
    locale,
    t: (key, params) => translate(locale, key, params)
  }), [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useTranslation(): I18nContextValue {
  return useContext(I18nContext);
}
