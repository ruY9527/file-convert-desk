import React from 'react';
import FilePickerRow from './FilePickerRow';
import { PdfToolContext } from './types';

/** 按书签/大纲拆分 PDF */
const OutlineSplitPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, outlineFile, setOutlineFile, handleOutlineSplit } = ctx;
  return (
    <div>
      <FilePickerRow t={t} file={outlineFile} onPick={async () => setOutlineFile((await pickPdfs(false))[0] || '')} />
      <button type="button" className="btn btn-primary" disabled={busy || !outlineFile} onClick={() => void handleOutlineSplit()}>
        {t('pdfOutlineRun')}
      </button>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '10px' }}>{t('pdfOutlineEmpty')}</div>
    </div>
  );
};

export default OutlineSplitPanel;
