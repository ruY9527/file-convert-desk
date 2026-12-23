import type { MouseEvent } from 'react';
import type { Copy } from '../config/site';
import { spotlightLeave, spotlightMove } from '../hooks/useSpotlight';
import {
  FileTextIcon,
  LayersIcon,
  ScanTextIcon,
  ShieldIcon,
  SparklesIcon,
  WorkflowIcon,
} from './Icons';

interface BentoFeaturesProps {
  t: Copy;
}

export function BentoFeatures({ t }: BentoFeaturesProps) {
  const c = t.bento.cards;
  const onMove = (e: MouseEvent<HTMLElement>) => spotlightMove(e);
  const onLeave = (e: MouseEvent<HTMLElement>) => spotlightLeave(e);

  return (
    <section className="section" id="features">
      <div className="container">
        <div className="section-head" data-reveal>
          <span className="eyebrow">{t.bento.eyebrow}</span>
          <h2 className="section-title">{t.bento.title}</h2>
          <p className="section-subtitle">{t.bento.subtitle}</p>
        </div>

        <div className="bento-grid">
          {/* 1. 大卡 · 全格式离线转换矩阵 */}
          <article
            className="bento-card wide spotlight"
            data-reveal
            onMouseMove={onMove}
            onMouseLeave={onLeave}
          >
            <span className="bento-icon">
              <LayersIcon size={20} />
            </span>
            <span className="bento-tag">{c.matrix.tag}</span>
            <h3 className="bento-title">{c.matrix.title}</h3>
            <p className="bento-desc">{c.matrix.desc}</p>
            <div className="bento-visual" aria-hidden="true">
              <span className="format-pill accent">PDF</span>
              <span className="format-arrow">↔</span>
              <span className="format-pill">DOCX</span>
              <span className="format-pill">MD</span>
              <span className="format-pill">HTML</span>
              <span className="format-pill">TXT</span>
              <span className="format-pill">RTF</span>
              <span className="format-pill">XLSX</span>
              <span className="format-pill">CSV</span>
              <span className="format-pill">PPTX</span>
              <span className="format-pill">EPUB</span>
              <span className="format-pill">PNG · JPG · WebP</span>
            </div>
          </article>

          {/* 2. 中卡 · 专业 PDF 工具箱 */}
          <article
            className="bento-card spotlight"
            id="pdf"
            data-reveal
            onMouseMove={onMove}
            onMouseLeave={onLeave}
          >
            <span className="bento-icon">
              <FileTextIcon size={20} />
            </span>
            <span className="bento-tag">{c.pdf.tag}</span>
            <h3 className="bento-title">{c.pdf.title}</h3>
            <p className="bento-desc">{c.pdf.desc}</p>
          </article>

          {/* 3. 中卡 · 离线 OCR */}
          <article
            className="bento-card spotlight"
            data-reveal
            onMouseMove={onMove}
            onMouseLeave={onLeave}
          >
            <span className="bento-icon">
              <ScanTextIcon size={20} />
            </span>
            <span className="bento-tag">{c.ocr.tag}</span>
            <h3 className="bento-title">{c.ocr.title}</h3>
            <p className="bento-desc">{c.ocr.desc}</p>
          </article>

          {/* 4. 中卡 · 富媒体 Markdown */}
          <article
            className="bento-card spotlight"
            data-reveal
            onMouseMove={onMove}
            onMouseLeave={onLeave}
          >
            <span className="bento-icon">
              <SparklesIcon size={20} />
            </span>
            <span className="bento-tag">{c.markdown.tag}</span>
            <h3 className="bento-title">{c.markdown.title}</h3>
            <p className="bento-desc">{c.markdown.desc}</p>
          </article>

          {/* 5. 中卡 · 签名 / 打码 / 脱敏 */}
          <article
            className="bento-card spotlight"
            data-reveal
            onMouseMove={onMove}
            onMouseLeave={onLeave}
          >
            <span className="bento-icon">
              <ShieldIcon size={20} />
            </span>
            <span className="bento-tag">{c.privacy.tag}</span>
            <h3 className="bento-title">{c.privacy.title}</h3>
            <p className="bento-desc">{c.privacy.desc}</p>
          </article>

          {/* 6. 大卡 · 专业效率工作流 */}
          <article
            className="bento-card wide spotlight"
            data-reveal
            onMouseMove={onMove}
            onMouseLeave={onLeave}
          >
            <span className="bento-icon">
              <WorkflowIcon size={20} />
            </span>
            <span className="bento-tag">{c.workflow.tag}</span>
            <h3 className="bento-title">{c.workflow.title}</h3>
            <p className="bento-desc">{c.workflow.desc}</p>
            <div className="bento-hint">{c.workflow.hint}</div>
          </article>
        </div>
      </div>
    </section>
  );
}
