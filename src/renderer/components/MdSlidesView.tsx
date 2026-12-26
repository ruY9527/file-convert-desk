import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

/** v5.2：Markdown 离线单文件 HTML 幻灯片编译器面板 */
const MdSlidesView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [inputPath, setInputPath] = useState('');
  const [title, setTitle] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [slideCount, setSlideCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);

  useEffect(() => {
    if (!externalPaths || externalPaths.length === 0) return;
    const md = externalPaths.find(p => /\.(md|markdown|txt)$/i.test(p));
    if (md) setInputPath(md);
  }, [externalPaths]);

  const pickMd = async () => {
    const picked = await window.electronAPI?.selectFiles();
    const md = picked?.find(p => /\.(md|markdown|txt)$/i.test(p)) || picked?.[0];
    if (md) setInputPath(md);
  };

  const handleBuild = async () => {
    if (!inputPath || !window.electronAPI) return;
    const out = await window.electronAPI.selectSavePath('slides.html', ['html']);
    if (!out) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const res = await window.electronAPI.mdSlidesBuild(inputPath, out, title.trim() || undefined, theme);
      setSlideCount(res.slideCount);
      setOutputs([res.outputPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <p className="doc-tools-intro">{t('mdSlidesIntro')}</p>
        <div className="doc-tools-row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickMd()}>{t('mdSlidesPickMd')}</button>
          <span className="doc-tools-path" title={inputPath}>{inputPath || t('toolNoFile')}</span>
        </div>
        <div className="doc-tools-row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
          <input className="input" placeholder={t('mdSlidesTitle')} value={title} onChange={e => setTitle(e.target.value)} style={{ minWidth: 200 }} />
          <select className="select" value={theme} onChange={e => setTheme(e.target.value as 'light' | 'dark')}>
            <option value="light">{t('mdSlidesThemeLight')}</option>
            <option value="dark">{t('mdSlidesThemeDark')}</option>
          </select>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !inputPath} onClick={() => void handleBuild()}>
            {t('mdSlidesBuildBtn')}
          </button>
        </div>
      </div>
      {slideCount !== null && (
        <div style={{ marginTop: 10, fontSize: 12, color: 'var(--color-primary)' }}>
          {slideCount} slides
        </div>
      )}
      <ToolOutputBanner t={t} error={error} outputs={outputs} />
    </div>
  );
};

export default MdSlidesView;
