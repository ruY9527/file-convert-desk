import { useEffect, useState } from 'react';
import { BentoFeatures } from './components/BentoFeatures';
import { DownloadSection } from './components/DownloadSection';
import { Footer } from './components/Footer';
import { FormatMatrix } from './components/FormatMatrix';
import { Hero } from './components/Hero';
import { Navbar } from './components/Navbar';
import { PrivacyCompare } from './components/PrivacyCompare';
import { TrustBar } from './components/TrustBar';
import { WorkflowSteps } from './components/WorkflowSteps';
import { COPY, type Lang, type Theme } from './config/site';
import { usePlatform } from './hooks/usePlatform';
import { useReveal } from './hooks/useReveal';

function initialTheme(): Theme {
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'light' ? 'light' : 'dark';
}

function initialLang(): Lang {
  return document.documentElement.getAttribute('lang') === 'en' ? 'en' : 'zh';
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [lang, setLang] = useState<Lang>(initialLang);
  const platform = usePlatform();
  const t = COPY[lang];

  useReveal();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('fcd-theme', theme);
    } catch {
      // 忽略存储不可用
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('lang', lang === 'en' ? 'en' : 'zh-CN');
    document.title = t.meta.title;
    const description = document.querySelector('meta[name="description"]');
    description?.setAttribute('content', t.meta.description);
    try {
      localStorage.setItem('fcd-lang', lang);
    } catch {
      // 忽略存储不可用
    }
  }, [lang, t.meta.description, t.meta.title]);

  return (
    <>
      <Navbar
        t={t}
        lang={lang}
        theme={theme}
        onToggleTheme={() => setTheme((v) => (v === 'dark' ? 'light' : 'dark'))}
        onToggleLang={() => setLang((v) => (v === 'zh' ? 'en' : 'zh'))}
      />
      <main>
        <Hero t={t} lang={lang} platform={platform} />
        <TrustBar t={t} />
        <BentoFeatures t={t} />
        <FormatMatrix t={t} lang={lang} />
        <WorkflowSteps t={t} />
        <PrivacyCompare t={t} />
        <DownloadSection t={t} />
      </main>
      <Footer t={t} />
    </>
  );
}
