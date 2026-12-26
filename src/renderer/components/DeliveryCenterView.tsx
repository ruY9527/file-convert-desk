import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import type { OfficeMetadataInfo } from '../../converter/office-metadata';
import ToolFileList from './pdf-tools/ToolFileList';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

/** v5.0：Office/EPUB 隐私净化与合规交付封包中心 */
const DeliveryCenterView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<string[]>(() => externalPaths || []);
  useEffect(() => {
    if (externalPaths && externalPaths.length > 0) {
      setFiles(prev => Array.from(new Set([...prev, ...externalPaths])));
    }
  }, [externalPaths]);
  const [metaInfo, setMetaInfo] = useState<OfficeMetadataInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  const pickFiles = async () => {
    const picked = await window.electronAPI?.selectFiles();
    if (picked && picked.length > 0) setFiles(prev => Array.from(new Set([...prev, ...picked])));
  };

  const handleInspectMeta = async () => {
    const target = files[0];
    if (!target || !window.electronAPI) return;
    setBusy(true);
    setError(null);
    try {
      setMetaInfo(await window.electronAPI.officeMetaInspect(target));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStripMeta = async () => {
    const target = files[0];
    if (!target || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath('clean-copy' + (target.slice(target.lastIndexOf('.')) || '.docx'), ['docx', 'xlsx', 'pptx', 'epub']);
    if (!out) return;
    setBusy(true);
    setError(null);
    try {
      const res = await window.electronAPI.officeMetaStrip(target, out);
      setOutputs([res.outputPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePackage = async () => {
    if (files.length === 0 || !window.electronAPI) return;
    const outZip = await window.electronAPI.selectSavePath('delivery-package.zip', ['zip']);
    if (!outZip) return;
    setBusy(true);
    setError(null);
    try {
      const res = await window.electronAPI.deliveryPackage({
        inputPaths: files,
        outputZipPath: outZip,
        includePreflightReport: true
      });
      setOutputs([res.outputZipPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('v5DeliveryIntro')}</p>
        <div className="doc-tools-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickFiles()}>{t('pdfSelectFiles')}</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || files.length === 0} onClick={() => void handleInspectMeta()}>{t('v5MetaInspect')}</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || files.length === 0} onClick={() => void handleStripMeta()}>{t('v5MetaStrip')}</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || files.length === 0} onClick={() => void handlePackage()}>{t('v5BuildPackage')}</button>
        </div>
      </div>
      {files.length > 0 && (
        <ToolFileList t={t} files={files} onRemove={i => setFiles(prev => prev.filter((_, idx) => idx !== i))} />
      )}
      {metaInfo && (
        <div className="tool-picker-card" style={{ marginTop: 10, padding: 10, fontSize: 12 }}>
          <strong>{metaInfo.format.toUpperCase()}</strong>: {metaInfo.populatedFields.join(', ') || '—'}
        </div>
      )}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default DeliveryCenterView;
