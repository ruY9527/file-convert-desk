import React from 'react';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

/** 读取、编辑与清除 PDF 元数据 */
const MetadataPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const { t, busy, pickPdfs, metadataFile, setMetadataFile, metadata, setMetadata,
    loadMetadata, handleSaveMetadata, handleStripMetadata } = ctx;
  return (
    <ToolPanelShell
      title={t('pdfMetadataTab')}
      desc={t('toolDescMetadata')}
      actions={(
        <>
          <button type="button" className="btn btn-secondary" disabled={busy || !metadataFile} onClick={() => void handleStripMetadata()}>
            {t('pdfMetadataStrip')}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !metadataFile} onClick={() => void handleSaveMetadata()}>
            {t('pdfMetadataSave')}
          </button>
        </>
      )}
    >
      <FilePickerRow
        t={t}
        file={metadataFile}
        onPick={async () => setMetadataFile((await pickPdfs(false))[0] || '')}
        onClear={() => setMetadataFile('')}
        extra={metadataFile && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadMetadata()}>
            {t('pdfMetadataLoad')}
          </button>
        )}
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
        {([
          ['title', 'pdfMetadataTitleField'],
          ['author', 'pdfMetadataAuthorField'],
          ['subject', 'pdfMetadataSubjectField'],
          ['creator', 'pdfMetadataCreatorField'],
          ['producer', 'pdfMetadataProducerField']
        ] as const).map(([field, labelKey]) => (
          <label key={field} style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {t(labelKey)}
            <input className="input" type="text" value={String(metadata[field] || '')}
              onChange={e => setMetadata(prev => ({ ...prev, [field]: e.target.value }))} />
          </label>
        ))}
        <label style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {t('pdfMetadataKeywordsField')}
          <input className="input" type="text" value={(metadata.keywords || []).join(', ')}
            onChange={e => setMetadata(prev => ({
              ...prev,
              keywords: e.target.value.split(',').map(k => k.trim()).filter(Boolean)
            }))} />
        </label>
      </div>
    </ToolPanelShell>
  );
};

export default MetadataPanel;
