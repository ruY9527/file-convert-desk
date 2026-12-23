import { GITHUB_URL, RELEASES_URL, type Copy, type Platform } from '../config/site';
import { AppMockup } from './AppMockup';
import { DownloadIcon, GitHubIcon } from './Icons';

interface HeroProps {
  t: Copy;
  lang: 'zh' | 'en';
  platform: Platform;
}

export function Hero({ t, lang, platform }: HeroProps) {
  const primaryLabel = t.hero.downloadByPlatform[platform];

  return (
    <section className="hero" id="top">
      <div className="container">
        <a className="hero-badge" href="#download">
          <span className="badge-dot" aria-hidden="true" />
          {t.hero.badge}
        </a>

        <h1 className="hero-title">
          {t.hero.titleLead}
          <span className="gradient-text">{t.hero.titleAccent}</span>
        </h1>

        <p className="hero-subtitle">{t.hero.subtitle}</p>

        <div className="hero-actions">
          <a
            className="btn btn-primary"
            href={RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <DownloadIcon size={17} />
            {primaryLabel}
          </a>
          <a className="btn btn-secondary" href="#download">
            {t.hero.viewAll}
          </a>
          <a
            className="btn btn-ghost"
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <GitHubIcon size={16} />
            {t.hero.source}
          </a>
        </div>

        <div className="hero-mockup-wrap">
          <AppMockup t={t} lang={lang} />
          <p className="mockup-caption">{t.hero.mockupCaption}</p>
        </div>
      </div>
    </section>
  );
}
