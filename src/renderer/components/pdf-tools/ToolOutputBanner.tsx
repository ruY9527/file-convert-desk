import React from 'react';
import { Translator } from '../../../i18n';
import SendToMenu from '../SendToMenu';

interface ToolOutputBannerProps {
  t: Translator;
  error: string | null;
  outputs: string[];
}

/** 公共结果/错误展示条，所有 PDF 子面板共用 */
const ToolOutputBanner: React.FC<ToolOutputBannerProps> = ({ t, error, outputs }) => (
  <>
    {error && <div style={{ marginTop: '12px', color: 'var(--color-error)', fontSize: '13px' }}>{error}</div>}
    {outputs.length > 0 && (
      <div style={{ marginTop: '14px', fontSize: '13px' }}>
        <div>{t('pdfToolboxDone', { count: outputs.length })}</div>
        {outputs.map((out, i) => (
          <div key={`${out}:${i}`} style={{ marginTop: '4px', wordBreak: 'break-all', color: 'var(--text-secondary)' }}>
            {t('pdfToolboxOutput')}：{out}
            <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '8px' }}
              onClick={() => window.electronAPI?.showItemInFolder(out)}>{t('openFolder')}</button>
            <SendToMenu filePath={out} size="sm" className="tool-output-send-to" />
          </div>
        ))}
      </div>
    )}
  </>
);

export default ToolOutputBanner;
