import React, { useMemo, useRef } from 'react';
import { AiDiffLine, computeLineDiff } from '../../main/ai-service';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';

interface AiDiffModalProps {
  before: string;
  after: string;
  onApply: () => void;
  onKeep: () => void;
}

const AiDiffModal: React.FC<AiDiffModalProps> = ({ before, after, onApply, onKeep }) => {
  const { t } = useTranslation();
  const lines = useMemo<AiDiffLine[]>(() => computeLineDiff(before, after), [before, after]);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y(dialogRef, onKeep);

  const color = (type: AiDiffLine['type']): string =>
    type === 'added' ? 'var(--diff-added-bg)' : type === 'removed' ? 'var(--diff-removed-bg)' : 'transparent';
  const prefix = (type: AiDiffLine['type']): string =>
    type === 'added' ? '+' : type === 'removed' ? '−' : ' ';

  return (
    <div
      role="presentation"
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={t('aiDiffTitle')} tabIndex={-1}
        className="card" style={{ width: '900px', maxWidth: '94vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column', margin: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ flex: 1 }}>{t('aiDiffTitle')}</h3>
        </div>
        <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--border-default)', borderRadius: '6px', fontFamily: 'Menlo, Monaco, monospace', fontSize: '12px' }}>
          <div aria-live="polite">
          {lines.map((line, index) => (
            <div key={index} style={{ background: color(line.type), padding: '2px 10px', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
              <span style={{ color: line.type === 'added' ? 'var(--color-success)' : line.type === 'removed' ? 'var(--color-error)' : 'var(--text-muted)', marginRight: '8px' }}>
                {prefix(line.type)}
              </span>
              {line.text}
            </div>
          ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '16px' }}>
          <button className="btn btn-secondary" onClick={onKeep}>{t('aiKeepOriginal')}</button>
          <button className="btn btn-primary" onClick={onApply}>{t('aiApply')}</button>
        </div>
      </div>
    </div>
  );
};

export default AiDiffModal;
