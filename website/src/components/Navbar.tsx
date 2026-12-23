import { useEffect, useState } from 'react';
import { GITHUB_URL, RELEASES_URL, type Copy } from '../config/site';
import {
  BrandMark,
  CloseIcon,
  DownloadIcon,
  GitHubIcon,
  MenuIcon,
  MoonIcon,
  SunIcon,
} from './Icons';

interface NavbarProps {
  t: Copy;
  lang: 'zh' | 'en';
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onToggleLang: () => void;
}

export function Navbar({
  t,
  lang,
  theme,
  onToggleTheme,
  onToggleLang,
}: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const links = [
    { href: '#features', label: t.nav.features },
    { href: '#formats', label: t.nav.formats },
    { href: '#pdf', label: t.nav.pdf },
    { href: '#privacy', label: t.nav.privacy },
    { href: '#download', label: t.nav.download },
  ];

  const themeLabel = theme === 'dark' ? t.nav.themeToLight : t.nav.themeToDark;
  const ThemeIcon = theme === 'dark' ? SunIcon : MoonIcon;

  return (
    <header className={`navbar${scrolled ? ' is-scrolled' : ''}`}>
      <div className="navbar-inner">
        <a className="brand" href="#top" aria-label={t.nav.brand}>
          <BrandMark className="brand-mark" />
          <span>{t.nav.brand}</span>
        </a>

        <nav className="nav-links" aria-label="Primary">
          {links.map((link) => (
            <a className="nav-link" key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>

        <div className="nav-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={themeLabel}
            title={themeLabel}
          >
            <ThemeIcon size={17} />
          </button>
          <button
            type="button"
            className="lang-btn"
            onClick={onToggleLang}
            aria-label={t.nav.langSwitch}
            title={t.nav.langSwitch}
          >
            {lang === 'zh' ? 'EN' : '中'}
          </button>
          <span className="nav-divider" aria-hidden="true" />
          <a
            className="icon-btn"
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.nav.github}
            title={t.nav.github}
          >
            <GitHubIcon size={17} />
          </a>
          <a className="btn btn-primary btn-sm" href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
            <DownloadIcon size={15} />
            {t.nav.cta}
          </a>
          <button
            type="button"
            className="icon-btn nav-menu-btn"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={t.nav.menu}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <CloseIcon size={19} /> : <MenuIcon size={19} />}
          </button>
        </div>
      </div>

      <div className={`mobile-menu${menuOpen ? ' is-open' : ''}`}>
        <nav className="mobile-menu-links" aria-label="Mobile">
          {links.map((link) => (
            <a
              className="nav-link"
              key={link.href}
              href={link.href}
              onClick={() => setMenuOpen(false)}
            >
              {link.label}
            </a>
          ))}
        </nav>
        <div className="mobile-menu-actions">
          <button
            type="button"
            className="lang-btn"
            onClick={onToggleLang}
            aria-label={t.nav.langSwitch}
          >
            {lang === 'zh' ? 'English' : '简体中文'}
          </button>
          <a
            className="icon-btn"
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.nav.github}
          >
            <GitHubIcon size={17} />
          </a>
        </div>
      </div>
    </header>
  );
}
