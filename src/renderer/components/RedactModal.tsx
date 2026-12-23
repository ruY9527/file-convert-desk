import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { REDACT_RULE_LABELS, RedactMatch, RedactRuleConfig, RedactRuleKey, isUnsafeRegexPattern } from '../../converter/redact-service';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { useToast } from './ToastProvider';
import { Shield } from './Icons';

interface RedactModalProps {
  initialFilePath?: string;
  onClose: () => void;
  /** 生成脱敏副本后回调，可用于把副本加入转换队列 */
  onUseAsInput?: (outputPath: string) => void;
}

const DEFAULT_RULES: RedactRuleConfig = {
  phone: true,
  'id-card': true,
  email: true,
  'bank-card': true,
  ip: true,
  custom: '',
  customIsRegex: false
};

const BUILTIN_KEYS: Exclude<RedactRuleKey, 'custom'>[] = ['phone', 'id-card', 'email', 'bank-card', 'ip'];

/** 离线隐私脱敏弹窗：预览命中、逐项取消误命中、输出脱敏副本（绝不覆盖原文件） */
const RedactModal: React.FC<RedactModalProps> = ({ initialFilePath, onClose, onUseAsInput }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y(dialogRef, onClose);

  const [filePath, setFilePath] = useState(initialFilePath || '');
  const [rules, setRules] = useState<RedactRuleConfig>(DEFAULT_RULES);
  const [text, setText] = useState('');
  const [matches, setMatches] = useState<RedactMatch[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputPath, setOutputPath] = useState<string | null>(null);

  const customUnsafe = useMemo(() =>
    !!rules.customIsRegex && !!rules.custom?.trim() && isUnsafeRegexPattern(rules.custom.trim()),
    [rules.custom, rules.customIsRegex]);

  const scan = useCallback(async (targetPath: string, config: RedactRuleConfig) => {
    if (!targetPath || !window.electronAPI) return;
    setLoading(true);
    setError(null);
    setOutputPath(null);
    try {
      const res = await window.electronAPI.redactScan(targetPath, config);
      setText(res.text);
      setMatches(res.matches);
      setTruncated(res.truncated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setMatches([]);
      setText('');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (filePath) void scan(filePath, rules);
    // 仅在切换文件时自动扫描，规则变更由「重新扫描」显式触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  const toggleRule = (key: Exclude<RedactRuleKey, 'custom'>) => {
    setRules(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleMatch = (id: string) => {
    setMatches(prev => prev.map(m => m.id === id ? { ...m, ignored: !m.ignored } : m));
  };

  const selectedCount = matches.filter(m => !m.ignored).length;

  const chooseFile = async () => {
    if (!window.electronAPI) return;
    const paths = await window.electronAPI.selectFiles();
    if (paths.length > 0) setFilePath(paths[0]);
  };

  const handleConfirm = async () => {
    if (!window.electronAPI || !filePath || selectedCount === 0) return;
    setBusy(true);
    setError(null);
    try {
      const out = await window.electronAPI.redactApply(filePath, matches);
      setOutputPath(out);
      toast(t('redactDone', { path: out }), 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const fileName = filePath.split(/[\\/]/).pop() || '';

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('redactTitle')}
        tabIndex={-1}
        className="card"
        style={{ width: '880px', maxWidth: '96vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column', margin: 0 }}
        onMouseDown={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <h3 style={{ flex: 1, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><Shield /> {t('redactTitle')}</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{t('previewClose')}</button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void chooseFile()}>
            {t('redactSelectFile')}
          </button>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all', flex: 1 }}>
            {fileName || t('redactNoFile')}
          </span>
        </div>

        <div style={{ border: '1px solid var(--border-default)', borderRadius: '8px', padding: '10px 12px', marginBottom: '10px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>{t('redactRules')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
            {BUILTIN_KEYS.map(key => (
              <label key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', cursor: 'pointer' }}>
                <input type="checkbox" checked={rules[key] === true} onChange={() => toggleRule(key)} />
                {REDACT_RULE_LABELS[key]}
              </label>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <input
              className="input input-sm"
              style={{ flex: 1, minWidth: '220px' }}
              type="text"
              value={rules.custom || ''}
              onChange={e => setRules(prev => ({ ...prev, custom: e.target.value }))}
              placeholder={t('redactCustom')}
            />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={rules.customIsRegex === true}
                onChange={e => setRules(prev => ({ ...prev, customIsRegex: e.target.checked }))}
              />
              {t('redactCustomRegex')}
            </label>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!filePath || loading || customUnsafe}
              onClick={() => void scan(filePath, rules)}
            >{t('redactRescan')}</button>
          </div>
          {customUnsafe && (
            <div style={{ fontSize: '12px', color: 'var(--color-warning)', marginTop: '6px' }}>{t('redactCustomUnsafe')}</div>
          )}
        </div>

        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '8px' }}>
          {t('redactHint')}
          {truncated && ' · 仅扫描前 2,000,000 字符'}
        </div>

        <div style={{ flex: 1, minHeight: '160px', overflow: 'auto', border: '1px solid var(--border-default)', borderRadius: '8px', background: 'var(--bg-surface)' }}>
          {loading && <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('previewLoading')}</div>}
          {!loading && error && <div style={{ padding: '24px', textAlign: 'center', color: 'var(--color-error)' }}>{error}</div>}
          {!loading && !error && matches.length === 0 && (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('redactEmpty')}</div>
          )}
          {!loading && !error && matches.length > 0 && (
            <div style={{ fontSize: '12px', padding: '10px 12px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-subtle)' }}>
              {t('redactMatches', { n: matches.length, m: selectedCount })}
            </div>
          )}
          {!loading && !error && matches.map(match => {
            const contextBefore = text.slice(Math.max(0, match.start - 16), match.start).replace(/\s+/g, ' ');
            const contextAfter = text.slice(match.end, Math.min(text.length, match.end + 16)).replace(/\s+/g, ' ');
            return (
              <label
                key={match.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px',
                  borderBottom: '1px solid var(--border-subtle)',
                  opacity: match.ignored ? 0.55 : 1,
                  cursor: 'pointer'
                }}
              >
                <input
                  type="checkbox"
                  checked={!match.ignored}
                  onChange={() => toggleMatch(match.id)}
                  aria-label={`${REDACT_RULE_LABELS[match.rule]} ${t('redactIgnore')}`}
                />
                <span className="redact-badge">{REDACT_RULE_LABELS[match.rule]}</span>
                <span style={{ flex: 1, minWidth: 0, wordBreak: 'break-all' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{contextBefore}</span>
                  <code style={{ color: 'var(--color-error)', textDecoration: 'line-through' }}>{match.original}</code>
                  <span style={{ color: 'var(--text-muted)' }}>{contextAfter}</span>
                  <span style={{ margin: '0 6px', color: 'var(--text-muted)' }}>→</span>
                  <code style={{ color: 'var(--color-success)' }}>{match.replacement}</code>
                </span>
              </label>
            );
          })}
        </div>

        {outputPath && (
          <div style={{ marginTop: '10px', fontSize: '12px', color: 'var(--text-secondary)', wordBreak: 'break-all', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ flex: 1 }}>{t('redactDone', { path: outputPath })}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.electronAPI?.showItemInFolder(outputPath)}>
              {t('openFolder')}
            </button>
            {onUseAsInput && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onUseAsInput(outputPath)}>
                {t('redactUseForConvert')}
              </button>
            )}
          </div>
        )}

        <div className="modal-actions" style={{ marginTop: '12px' }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || loading || selectedCount === 0 || !filePath} onClick={() => void handleConfirm()}>
            {t('redactConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default RedactModal;
