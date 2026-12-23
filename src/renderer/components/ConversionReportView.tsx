import React, { useState } from 'react';
import { ConversionReport } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';

interface ConversionReportViewProps {
  report: ConversionReport;
  duration?: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** 可折叠的转换体检报告：默认收起，不打扰普通用户 */
const ConversionReportView: React.FC<ConversionReportViewProps> = ({ report, duration }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const delta = report.sizeDeltaPercent;
  const deltaText = delta < 0 ? `${delta}%` : delta > 0 ? `+${delta}%` : '0%';

  return (
    <details
      style={{ marginTop: '10px', fontSize: '12px', color: 'var(--text-secondary)', textAlign: 'left' }}
      open={open}
      onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary style={{ cursor: 'pointer' }}>{t('reportTitle')}</summary>
      <div style={{ marginTop: '8px', padding: '8px 12px', borderRadius: '6px', background: 'var(--bg-surface)' }}>
        <div>{t('reportSize')}：{formatBytes(report.inputSize)} → {formatBytes(report.outputSize)}（{deltaText}）</div>
        {typeof duration === 'number' && <div>{t('reportDuration')}：{duration} ms</div>}
        {report.warnings.length > 0 && (
          <ul style={{ margin: '6px 0 0', paddingLeft: '18px', color: 'var(--color-warning)' }}>
            {report.warnings.map((w, i) => <li key={`${w.code}:${i}`}>{w.message}</li>)}
          </ul>
        )}
      </div>
    </details>
  );
};

export default ConversionReportView;
