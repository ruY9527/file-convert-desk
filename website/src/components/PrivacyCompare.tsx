import type { Copy } from '../config/site';
import { spotlightLeave, spotlightMove } from '../hooks/useSpotlight';
import { CheckIcon, XMarkIcon } from './Icons';

export function PrivacyCompare({ t }: { t: Copy }) {
  return (
    <section className="section" id="privacy">
      <div className="container">
        <div className="section-head" data-reveal>
          <span className="eyebrow">{t.privacy.eyebrow}</span>
          <h2 className="section-title">{t.privacy.title}</h2>
          <p className="section-subtitle">{t.privacy.subtitle}</p>
        </div>

        <div className="compare-grid">
          <article
            className="compare-card online spotlight"
            data-reveal
            onMouseMove={spotlightMove}
            onMouseLeave={spotlightLeave}
          >
            <div className="compare-badge">
              <span className="compare-badge-dot" aria-hidden="true" />
              {t.privacy.online.badge}
            </div>
            <ul className="compare-list">
              {t.privacy.online.items.map((item) => (
                <li key={item}>
                  <XMarkIcon className="icon-x" size={16} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>

          <article
            className="compare-card local spotlight"
            data-reveal
            onMouseMove={spotlightMove}
            onMouseLeave={spotlightLeave}
          >
            <div className="compare-badge">
              <span className="compare-badge-dot" aria-hidden="true" />
              {t.privacy.local.badge}
            </div>
            <ul className="compare-list">
              {t.privacy.local.items.map((item) => (
                <li key={item}>
                  <CheckIcon className="icon-check" size={16} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>
        </div>
      </div>
    </section>
  );
}
