import React from 'react';
import { PdfToolContext } from './types';

/** 合并多个 PDF（支持排序、移除） */
const MergePanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, mergeFiles, setMergeFiles, move, handleMerge } = ctx;
  return (
    <div>
      <button type="button" className="btn btn-secondary" onClick={async () => {
        const picked = await pickPdfs(true);
        if (picked.length > 0) setMergeFiles(prev => [...prev, ...picked]);
      }}>
        {t('pdfSelectFiles')}
      </button>
      {mergeFiles.length > 0 && (
        <ul style={{ margin: '12px 0', paddingLeft: '18px', fontSize: '13px' }}>
          {mergeFiles.map((file, index) => (
            <li key={`${file}:${index}`} style={{ marginBottom: '6px', wordBreak: 'break-all' }}>
              {file}
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '8px' }}
                disabled={index === 0} onClick={() => move(mergeFiles, index, -1, setMergeFiles)}>{t('pdfMoveUp')}</button>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '4px' }}
                disabled={index === mergeFiles.length - 1} onClick={() => move(mergeFiles, index, 1, setMergeFiles)}>{t('pdfMoveDown')}</button>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '4px' }}
                onClick={() => setMergeFiles(prev => prev.filter((_, i) => i !== index))}>{t('remove')}</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn-primary" disabled={busy || mergeFiles.length < 2} onClick={() => void handleMerge()}>
        {t('pdfMergeRun')}
      </button>
    </div>
  );
};

export default MergePanel;
