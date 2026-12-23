import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SignatureItem } from '../../main/signature-store';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import { useToast } from './ToastProvider';
import { useDialogs } from './DialogProvider';
import { Alert, Pen } from './Icons';

interface SignaturePadModalProps {
  onSelect: (dataUrl: string, name: string) => void;
  onClose: () => void;
}

interface Point {
  x: number;
  y: number;
}

/** 手写签名板（HTML5 Canvas 平滑贝塞尔）+ 本地透明 PNG 印章库 */
const SignaturePadModal: React.FC<SignaturePadModalProps> = ({ onSelect, onClose }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { confirm, prompt } = useDialogs();
  const dialogRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const pointsRef = useRef<Point[]>([]);
  useModalA11y(dialogRef, onClose);

  const [color, setColor] = useState('#000000');
  const [width, setWidth] = useState(3);
  const [name, setName] = useState('');
  const [items, setItems] = useState<SignatureItem[]>([]);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      setItems(await window.electronAPI.signatureList());
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [toast]);

  useEffect(() => { void reload(); }, [reload]);

  const getPoint = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (event.currentTarget.width / rect.width),
      y: (event.clientY - rect.top) * (event.currentTarget.height / rect.height)
    };
  };

  /** 二次贝塞尔中点插值，消除折线锯齿 */
  const drawSmoothStroke = useCallback((ctx: CanvasRenderingContext2D, pts: Point[]) => {
    if (pts.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }, [color, width]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    pointsRef.current = [getPoint(event)];
    const ctx = event.currentTarget.getContext('2d');
    if (ctx) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pointsRef.current[0].x, pointsRef.current[0].y, width / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = event.currentTarget.getContext('2d');
    if (!ctx) return;
    const prev = pointsRef.current;
    const next = [...prev, getPoint(event)];
    ctx.clearRect(0, 0, event.currentTarget.width, event.currentTarget.height);
    drawSmoothStroke(ctx, next);
    pointsRef.current = next;
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    pointsRef.current = [];
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  };

  const handleSave = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !window.electronAPI) return;
    const dataUrl = canvas.toDataURL('image/png');
    setBusy(true);
    try {
      const saved = await window.electronAPI.signatureSave(name || `签名-${new Date().toISOString().slice(0, 10)}`, dataUrl);
      setName('');
      await reload();
      toast(t('sigSave') + '：' + saved.name, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!window.electronAPI) return;
    try {
      const paths = await window.electronAPI.selectFiles();
      const png = paths.find(p => p.toLowerCase().endsWith('.png'));
      if (!png) {
        toast(t('sigImportPng'), 'warning');
        return;
      }
      const saved = await window.electronAPI.signatureImport(png);
      await reload();
      toast(t('sigSave') + '：' + saved.name, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleRename = async (item: SignatureItem) => {
    const next = await prompt({ title: t('sigRename'), defaultValue: item.name });
    if (!next || next === item.name || !window.electronAPI) return;
    try {
      await window.electronAPI.signatureRename(item.id, next);
      await reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleDelete = async (item: SignatureItem) => {
    const ok = await confirm(`${t('sigDelete')}「${item.name}」？`);
    if (!ok || !window.electronAPI) return;
    try {
      await window.electronAPI.signatureDelete(item.id);
      await reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('sigPadTitle')}
        tabIndex={-1}
        className="card"
        style={{ width: '760px', maxWidth: '96vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column', margin: 0 }}
        onMouseDown={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
          <h3 style={{ flex: 1, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><Pen /> {t('sigPadTitle')}</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{t('previewClose')}</button>
        </div>
        <div style={{
          background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning-border)',
          borderRadius: '6px', padding: '8px 12px', fontSize: '12px', color: 'var(--color-warning)', marginBottom: '12px'
        }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Alert /> {t('sigDisclaimer')}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '8px', fontSize: '12px' }}>
          <span>{t('sigColor')}</span>
          {(['#000000', '#1647a8', '#cf1322'] as const).map(c => (
            <button
              key={c}
              type="button"
              aria-label={c}
              onClick={() => setColor(c)}
              style={{
                width: '22px', height: '22px', borderRadius: '50%', background: c, cursor: 'pointer',
                border: color === c ? '2px solid var(--color-primary)' : '1px solid var(--border-default)'
              }}
            />
          ))}
          <span style={{ marginLeft: '8px' }}>{t('sigWidth')}</span>
          {([2, 3, 5, 8] as const).map(w => (
            <button key={w} type="button" className={`segment-btn ${width === w ? 'active' : ''}`} onClick={() => setWidth(w)}>
              {w}px
            </button>
          ))}
        </div>

        <canvas
          ref={canvasRef}
          width={680}
          height={200}
          aria-label={t('sigDraw')}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{
            width: '100%', height: '200px', display: 'block',
            background: 'var(--pdf-page-bg)', border: '1px solid var(--border-default)', borderRadius: '8px',
            touchAction: 'none', cursor: 'crosshair'
          }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
          <input
            className="input input-sm"
            style={{ flex: 1, minWidth: '160px' }}
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={t('sigName')}
          />
          <button type="button" className="btn btn-secondary btn-sm" onClick={clearCanvas}>{t('sigClear')}</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void handleSave()}>{t('sigSave')}</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void handleImport()}>{t('sigImportPng')}</button>
        </div>

        <div style={{ fontSize: '12px', fontWeight: 600, margin: '14px 0 8px' }}>{t('sigLibrary')}</div>
        <div className="signature-grid" style={{ flex: 1, minHeight: '100px', overflow: 'auto' }}>
          {items.length === 0 && <div style={{ color: 'var(--text-muted)', padding: '16px', textAlign: 'center' }}>{t('sigEmpty')}</div>}
          {items.map(item => (
            <div key={item.id} className="signature-card">
              <img src={item.dataUrl} alt={item.name} />
              <div style={{ fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.name}>{item.name}</div>
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'center' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onSelect(item.dataUrl, item.name)}>
                  {t('sigUse')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleRename(item)}>{t('sigRename')}</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleDelete(item)}>{t('sigDelete')}</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default SignaturePadModal;
