import { useState } from 'react';
import {
  FORMATS,
  MATRIX_FILTERS,
  SOURCE_CAPABILITIES,
  type Copy,
  type Lang,
} from '../config/site';
import { spotlightLeave, spotlightMove } from '../hooks/useSpotlight';
import { InfoIcon, SparklesIcon } from './Icons';

interface FormatMatrixProps {
  t: Copy;
  lang: Lang;
}

export function FormatMatrix({ t, lang }: FormatMatrixProps) {
  const [filterId, setFilterId] = useState('all');
  const [selected, setSelected] = useState('pdf');

  const activeFilter =
    MATRIX_FILTERS.find((f) => f.id === filterId) ?? MATRIX_FILTERS[0];
  const visibleSources = activeFilter.sources.length
    ? activeFilter.sources
    : SOURCE_CAPABILITIES.map((c) => c.id);

  const capability =
    SOURCE_CAPABILITIES.find((c) => c.id === selected) ?? SOURCE_CAPABILITIES[0];
  const sourceFormat = FORMATS.find((f) => f.id === capability.id);

  const onFilterClick = (id: string) => {
    const next = MATRIX_FILTERS.find((f) => f.id === id) ?? MATRIX_FILTERS[0];
    const nextSources = next.sources.length
      ? next.sources
      : SOURCE_CAPABILITIES.map((c) => c.id);
    setFilterId(id);
    if (!nextSources.includes(selected)) {
      setSelected(nextSources[0]);
    }
  };

  return (
    <section className="section" id="formats">
      <div className="container">
        <div className="section-head" data-reveal>
          <span className="eyebrow">{t.matrix.eyebrow}</span>
          <h2 className="section-title">{t.matrix.title}</h2>
          <p className="section-subtitle">{t.matrix.subtitle}</p>
        </div>

        <div className="matrix-controls" role="group" aria-label={t.matrix.filterLabel}>
          {MATRIX_FILTERS.map((filter) => (
            <button
              type="button"
              key={filter.id}
              className={`filter-pill${filter.id === filterId ? ' is-active' : ''}`}
              aria-pressed={filter.id === filterId}
              onClick={() => onFilterClick(filter.id)}
            >
              {filter.label[lang]}
            </button>
          ))}
        </div>

        <div className="matrix-board" data-reveal>
          <div
            className="matrix-sources"
            role="listbox"
            aria-label={t.matrix.sourceCol}
          >
            {visibleSources.map((id) => {
              const format = FORMATS.find((f) => f.id === id);
              if (!format) return null;
              return (
                <button
                  type="button"
                  key={id}
                  role="option"
                  aria-selected={id === selected}
                  className={`matrix-source-btn${id === selected ? ' is-active' : ''}`}
                  onClick={() => setSelected(id)}
                >
                  <span className="matrix-source-name">{format.label}</span>
                  <span className="matrix-source-ext">{format.ext}</span>
                </button>
              );
            })}
          </div>

          <div
            className="matrix-detail spotlight"
            onMouseMove={spotlightMove}
            onMouseLeave={spotlightLeave}
          >
            <div className="matrix-detail-head">
              <div className="matrix-detail-title">
                {sourceFormat?.label ?? selected}
                <span className="format-arrow"> → </span>
                <span className="gradient-text">{t.matrix.targetCol}</span>
              </div>
              <div className="matrix-detail-sub">
                {capability.targets.length} {lang === 'zh' ? '种可导出格式' : 'export targets'}
              </div>
            </div>

            <div className="matrix-targets-label">{t.matrix.targetCol}</div>
            <div className="matrix-targets" aria-live="polite">
              {FORMATS.map((format) => {
                const active = capability.targets.includes(format.id);
                return (
                  <span
                    key={format.id}
                    className={`matrix-target${active ? ' is-active' : ''}`}
                  >
                    <span className="matrix-target-dot" aria-hidden="true" />
                    {format.label}
                    <span aria-hidden="true" style={{ opacity: 0.6 }}>
                      {format.ext}
                    </span>
                  </span>
                );
              })}
            </div>

            <div className="matrix-capability">
              <SparklesIcon size={17} />
              <div>
                <div className="matrix-capability-label">{t.matrix.capability}</div>
                <p className="matrix-capability-text">{capability.note[lang]}</p>
              </div>
            </div>

            <div className="matrix-boundary">
              <div className="matrix-boundary-title">
                <InfoIcon size={15} />
                {t.matrix.boundaryTitle}
              </div>
              <p>{t.matrix.boundary}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
