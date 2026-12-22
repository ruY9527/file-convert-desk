import React, { useMemo } from 'react';
import { AiDiffLine, computeLineDiff } from '../../main/ai-service';
import { useTranslation } from '../../i18n/I18nProvider';

interface AiDiffModalProps {
  before: string;
  after: string;
  onApply: () => void;
  onKeep: () => void;
}

const AiDiffModal: React.FC<AiDiffModalProps> = ({ before, after, onApply, onKeep }) => {
  const { t } = useTranslation();
  const lines = useMemo<AiDiffLine[]>(() => computeLineDiff(before, after), [before, after]);

  const color = (type: AiDiffLine['type']): string =>
    type === 'added' ? '#e8ffea' : type === 'removed' ? '#fff1f0' : 'transparent';
  const prefix = (type: AiDiffLine['type']): string =>
    type === 'added' ? '+' : type === 'removed' ? '−' : ' ';

  return (
    <div
      role="presentation"
      onKeyDown={(event) => { if (event.key === 'Escape') onKeep(); }}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100
      }}
    >
      <div className="card" style={{ width: '900px', maxWidth: '94vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column', margin: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ flex: 1 }}>{t('aiDiffTitle')}</h3>
        </div>
        <div style={{ flex: 1, overflow: 'auto', border: '1px solid #e8e8e8', borderRadius: '6px', fontFamily: 'Menlo, Monaco, monospace', fontSize: '12px' }}>
          {lines.map((line, index) => (
            <div key={index} style={{ background: color(line.type), padding: '2px 10px', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
              <span style={{ color: line.type === 'added' ? '#389e0d' : line.type === 'removed' ? '#cf1322' : '#999', marginRight: '8px' }}>
                {prefix(line.type)}
              </span>
              {line.text}
            </div>
          ))}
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
