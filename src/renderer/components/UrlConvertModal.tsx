import React, { useRef, useState } from 'react';
import { FileFormat } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { FORMAT_NAMES } from '../utils/file';
import { Link } from './Icons';

interface UrlConvertModalProps {
  onClose: () => void;
}

const URL_TARGETS: FileFormat[] = ['pdf', 'md', 'epub', 'docx', 'html', 'txt'];

/** v2.8 阶段 2：主动提交公开 URL 离线保存；平时零网络请求 */
const UrlConvertModal: React.FC<UrlConvertModalProps> = ({ onClose }) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState<FileFormat>('pdf');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useModalA11y(ref, onClose);

  const submit = async () => {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.electronAPI?.urlFetchConvert(url.trim(), format);
      if (result) onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // 优先展示已翻译的安全/登录墙提示
      if (/仅允许 http/i.test(message)) setError(t('urlBlocked'));
      else if (/登录|反爬|验证码|login|captcha/i.test(message)) setError(t('urlLoginWall'));
      else if (/10MB/i.test(message)) setError(t('urlTooLarge'));
      else if (/超时|timeout/i.test(message)) setError(t('urlTimeout'));
      else setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal" ref={ref} role="dialog" aria-modal="true" aria-label={t('urlConvertTitle')} tabIndex={-1}>
        <div className="modal-title"><Link /> {t('urlConvertTitle')}</div>
        <div className="modal-body doc-tools-pane" style={{ marginTop: '12px' }}>
          <div className="doc-tools-hint">{t('urlConvertHint')}</div>
          <div className="doc-tools-field">
            <label className="doc-tools-label" htmlFor="url-input">URL</label>
            <input
              id="url-input"
              className="input"
              type="url"
              value={url}
              placeholder={t('urlPlaceholder')}
              autoFocus
              onChange={e => setUrl(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void submit(); }}
            />
          </div>
          <div className="doc-tools-field">
            <label className="doc-tools-label" htmlFor="url-format">{t('convertTo')}</label>
            <select id="url-format" className="select" value={format} onChange={e => setFormat(e.target.value as FileFormat)}>
              {URL_TARGETS.map(target => <option key={target} value={target}>{FORMAT_NAMES[target]}</option>)}
            </select>
          </div>
          {error && <div className="history-error">{error}</div>}
          {busy && <div className="doc-tools-hint">{t('urlFetching')}</div>}
        </div>
        <div className="modal-actions" style={{ marginTop: '16px' }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onClose}>{t('cancel')}</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !url.trim()} onClick={() => void submit()}>
            {t('urlStartFetch')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default UrlConvertModal;
