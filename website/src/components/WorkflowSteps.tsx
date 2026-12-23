import type { Copy } from '../config/site';
import { spotlightLeave, spotlightMove } from '../hooks/useSpotlight';

export function WorkflowSteps({ t }: { t: Copy }) {
  return (
    <section className="section" id="workflow">
      <div className="container">
        <div className="section-head" data-reveal>
          <span className="eyebrow">{t.workflow.eyebrow}</span>
          <h2 className="section-title">{t.workflow.title}</h2>
          <p className="section-subtitle">{t.workflow.subtitle}</p>
        </div>

        <div className="workflow-grid">
          {t.workflow.steps.map((step) => (
            <article
              className="workflow-card spotlight"
              key={step.num}
              data-reveal
              onMouseMove={spotlightMove}
              onMouseLeave={spotlightLeave}
            >
              <div className="workflow-num gradient-text">{step.num}</div>
              <h3 className="workflow-title">{step.title}</h3>
              <p className="workflow-desc">{step.desc}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
