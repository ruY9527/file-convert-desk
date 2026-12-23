import type { Copy } from '../config/site';

export function TrustBar({ t }: { t: Copy }) {
  return (
    <section className="trust-bar" aria-label="Key metrics">
      <div className="container trust-inner">
        {t.trust.items.map((item) => (
          <div className="trust-item" key={item.label}>
            <span className="trust-value">{item.value}</span>
            <span className="trust-label">{item.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
