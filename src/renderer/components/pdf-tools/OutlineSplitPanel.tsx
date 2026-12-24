import React from 'react';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** 按书签/大纲拆分 PDF（未选文件时不提前展示报错，仅在真正拆分且无书签时显示条件提示） */
const OutlineSplitPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const {
    t, busy, pickPdfs, outlineFile, setOutlineFile,
    outlineNoBookmarks, clearOutlineNotice, goToSplit, handleOutlineSplit
  } = ctx;
  return (
    <ToolPanelShell
      title={t('pdfOutlineTab')}
      desc={t('toolDescOutline')}
      actions={(
        <button type="button" className="btn btn-primary" disabled={busy || !outlineFile} onClick={() => void handleOutlineSplit()}>
          {t('pdfOutlineRun')}
        </button>
      )}
    >
      <FilePickerRow
        t={t}
        file={outlineFile}
        onPick={async () => {
          clearOutlineNotice();
          setOutlineFile((await pickPdfs(false))[0] || '');
        }}
        onClear={() => {
          clearOutlineNotice();
          setOutlineFile('');
        }}
      />
      {outlineNoBookmarks && (
        <div className="tool-notice-warning" role="status">
          <span>{t('pdfOutlineEmpty')}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={goToSplit}>
            {t('toolGoToSplit')}
          </button>
        </div>
      )}
    </ToolPanelShell>
  );
};

export default OutlineSplitPanel;
