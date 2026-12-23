import {
  GITHUB_URL,
  resolveFooterHref,
  type Copy,
} from '../config/site';
import { BrandMark, GitHubIcon } from './Icons';

export function Footer({ t }: { t: Copy }) {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <a className="brand" href="#top" aria-label={t.nav.brand}>
              <BrandMark className="brand-mark" />
              <span>{t.nav.brand}</span>
            </a>
            <p className="footer-tagline">{t.footer.tagline}</p>
            <a
              className="icon-btn"
              style={{ marginTop: 14 }}
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t.nav.github}
            >
              <GitHubIcon size={18} />
            </a>
          </div>

          {t.footer.columns.map((column) => (
            <div key={column.title}>
              <div className="footer-col-title">{column.title}</div>
              <ul className="footer-links">
                {column.links.map((link) => {
                  const href = resolveFooterHref(link.href);
                  const external = /^https?:\/\//.test(href);
                  return (
                    <li key={`${column.title}-${link.label}`}>
                      <a
                        href={href}
                        target={external ? '_blank' : undefined}
                        rel={external ? 'noopener noreferrer' : undefined}
                      >
                        {link.label}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <div className="footer-bottom">
          <span>
            © {new Date().getFullYear()} {t.nav.brand} · {t.footer.license}
          </span>
          <span className="mono">Built for local-first productivity</span>
        </div>
      </div>
    </footer>
  );
}
