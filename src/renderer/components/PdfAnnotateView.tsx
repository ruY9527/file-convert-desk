import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PdfAnnotation } from '../../converter/pdf-annotate';
import { useTranslation } from '../../i18n/I18nProvider';
import { useToast } from './ToastProvider';
import SignaturePadModal from './SignaturePadModal';

type UiAnnotation = PdfAnnotation & { id: string };
type Tool = 'select' | 'redact' | 'text';
type DragMode = 'move' | 'resize' | 'draw';

interface DragState {
  mode: DragMode;
  id?: string;
  startX: number;
  startY: number;
  origin: { x: number; y: number; width: number; height: number };
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const nextId = () => `ann-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** PDF 工具箱「安全与标注」：签名/印章、真实打码、文字标注与拖拽缩放 */
const PdfAnnotateView: React.FC<{ initialPath?: string }> = ({ initialPath }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const [filePath, setFilePath] = useState('');
  const [pageCount, setPageCount] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageImages, setPageImages] = useState<Record<number, string>>({});
  const [annotations, setAnnotations] = useState<UiAnnotation[]>([]);
  const [history, setHistory] = useState<UiAnnotation[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [redactColor, setRedactColor] = useState<'#000000' | '#ffffff'>('#000000');
  const [textInput, setTextInput] = useState('');
  const [fontSize, setFontSize] = useState(14);
  const [textColor, setTextColor] = useState('#cf1322');
  const [draftRect, setDraftRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputPath, setOutputPath] = useState<string | null>(null);

  const pushHistory = useCallback(() => {
    setHistory(prev => [...prev.slice(-19), annotations]);
  }, [annotations]);

  const openPdf = async (pdf: string) => {
    if (!window.electronAPI) return;
    try {
      setBusy(true);
      setError(null);
      setOutputPath(null);
      const count = await window.electronAPI.pdfPageCount(pdf);
      const indices = Array.from({ length: Math.min(count, 60) }, (_, i) => i);
      const thumbs = await window.electronAPI.pdfThumbnails(pdf, indices, 0.9);
      const map: Record<number, string> = {};
      for (const thumb of thumbs) map[thumb.sourceIndex] = thumb.data;
      setFilePath(pdf);
      setPageCount(count);
      setPageImages(map);
      setPageIndex(0);
      setAnnotations([]);
      setHistory([]);
      setSelectedId(null);
      if (count > 60) toast(`文件共 ${count} 页，当前仅可视化前 60 页`, 'warning');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const loadPdf = async () => {
    if (!window.electronAPI) return;
    const paths = await window.electronAPI.selectFiles();
    const pdf = paths.find(p => p.toLowerCase().endsWith('.pdf'));
    if (!pdf) return;
    await openPdf(pdf);
  };

  // v3.7 阶段 3：「继续处理」预填路径自动加载
  useEffect(() => {
    if (initialPath && /\.pdf$/i.test(initialPath)) void openPdf(initialPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPath]);

  const pointFromEvent = (event: React.PointerEvent): { x: number; y: number } => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: clamp01((event.clientX - rect.left) / rect.width),
      y: clamp01((event.clientY - rect.top) / rect.height)
    };
  };

  const commitDrag = (_event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.mode === 'draw' && draftRect) {
      const rect = draftRect;
      setDraftRect(null);
      if (rect.width >= 0.01 && rect.height >= 0.01) {
        const item: UiAnnotation = { id: nextId(), type: 'redact', pageIndex, color: redactColor, ...rect };
        setAnnotations(prev => [...prev, item]);
        setSelectedId(item.id);
        setTool('select');
      } else {
        // 未形成有效框选，回退开始时的历史快照
        setHistory(prev => prev.slice(0, -1));
      }
      return;
    }
    // move / resize 的实时状态已在 pointermove 中写入，历史快照在拖拽开始时保存
  };

  const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (tool !== 'redact') {
      setSelectedId(null);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointFromEvent(event);
    pushHistory();
    dragRef.current = {
      mode: 'draw', startX: point.x, startY: point.y,
      origin: { x: point.x, y: point.y, width: 0, height: 0 }
    };
    setDraftRect({ x: point.x, y: point.y, width: 0, height: 0 });
  };

  const handleStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const point = pointFromEvent(event);
    if (drag.mode === 'draw') {
      setDraftRect({
        x: Math.min(drag.startX, point.x),
        y: Math.min(drag.startY, point.y),
        width: Math.abs(point.x - drag.startX),
        height: Math.abs(point.y - drag.startY)
      });
      return;
    }
    const dx = point.x - drag.startX;
    const dy = point.y - drag.startY;
    if (drag.mode === 'move') {
      setAnnotations(prev => prev.map(item => item.id === drag.id ? {
        ...item,
        x: clamp01(Math.min(drag.origin.x + dx, 1 - drag.origin.width)),
        y: clamp01(Math.min(drag.origin.y + dy, 1 - drag.origin.height))
      } : item));
    } else if (drag.mode === 'resize') {
      const scale = Math.max(
        0.05,
        Math.min(
          (1 - drag.origin.x) / Math.max(drag.origin.width, 0.01),
          (1 - drag.origin.y) / Math.max(drag.origin.height, 0.01),
          Math.max(dx / Math.max(drag.origin.width, 0.01), dy / Math.max(drag.origin.height, 0.01))
        )
      );
      setAnnotations(prev => prev.map(item => item.id === drag.id ? {
        ...item,
        width: clamp01(drag.origin.width * scale),
        height: clamp01(drag.origin.height * scale)
      } : item));
    }
  };

  const handleStagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    commitDrag(event);
  };

  const startItemDrag = (event: React.PointerEvent, item: UiAnnotation, mode: 'move' | 'resize') => {
    if (tool !== 'select') return;
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pushHistory();
    setSelectedId(item.id);
    dragRef.current = {
      mode, id: item.id, startX: pointFromEvent(event).x, startY: pointFromEvent(event).y,
      origin: { x: item.x, y: item.y, width: item.width, height: item.height }
    };
  };

  const addItem = (item: UiAnnotation) => {
    pushHistory();
    setAnnotations(prev => [...prev, item]);
    setSelectedId(item.id);
    setTool('select');
  };

  const handleAddText = () => {
    const value = textInput.trim();
    if (!value || !filePath) return;
    addItem({
      id: nextId(), type: 'text', pageIndex,
      x: 0.1, y: 0.1, width: 0.35, height: Math.max(0.04, fontSize / 720),
      text: value, fontSize, color: textColor
    });
    setTextInput('');
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory(h => h.slice(0, -1));
    setAnnotations(prev);
    setSelectedId(null);
  };

  const handleDeleteSelected = () => {
    if (!selectedId) return;
    pushHistory();
    setAnnotations(prev => prev.filter(item => item.id !== selectedId));
    setSelectedId(null);
  };

  const handleExport = async () => {
    if (!window.electronAPI || !filePath || annotations.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const base = filePath.split(/[\\/]/).pop()?.replace(/\.pdf$/i, '') || 'document';
      const target = await window.electronAPI.selectSavePath(`${base}-annotated.pdf`, ['pdf']);
      if (!target) return;
      const out = await window.electronAPI.pdfAnnotate(filePath, target, annotations);
      setOutputPath(out);
      toast(t('annotateDone', { path: out }), 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const currentAnnotations = annotations.filter(item => item.pageIndex === pageIndex);
  const currentImage = pageImages[pageIndex];

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void loadPdf()}>
          {t('annotateSelectPdf')}
        </button>
        {filePath && <span style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all', flex: 1 }}>{filePath}</span>}
      </div>

      {!filePath && <div style={{ fontSize: '13px', color: 'var(--text-secondary)', padding: '20px 0' }}>{t('annotateHint')}</div>}

      {filePath && (
        <div className="annotate-layout">
          <div className="annotate-pages" role="listbox" aria-label={t('annotatePages')}>
            {Array.from({ length: Math.min(pageCount, 60) }, (_, i) => (
              <button
                key={i}
                type="button"
                role="option"
                aria-selected={pageIndex === i}
                className={`annotate-page-btn ${pageIndex === i ? 'active' : ''}`}
                onClick={() => setPageIndex(i)}
              >
                {pageImages[i] ? <img src={`data:image/png;base64,${pageImages[i]}`} alt={`第 ${i + 1} 页`} /> : null}
                <span>{i + 1}</span>
              </button>
            ))}
          </div>

          <div className="annotate-main">
            <div className="annotate-toolbar" role="toolbar" aria-label={t('pdfAnnotateTitle')}>
              {([
                ['select', 'annotateToolSelect'], ['redact', 'annotateToolRedact'], ['text', 'annotateToolText']
              ] as const).map(([key, label]) => (
                <button key={key} type="button" className={`segment-btn ${tool === key ? 'active' : ''}`} onClick={() => setTool(key)}>
                  {t(label)}
                </button>
              ))}
              <button type="button" className="segment-btn" onClick={() => setSigModalOpen(true)}>
                {t('annotateToolSignature')}
              </button>
              <span style={{ flex: 1 }} />
              <button type="button" className="btn btn-secondary btn-sm" disabled={history.length === 0} onClick={handleUndo}>
                {t('annotateUndo')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={!selectedId} onClick={handleDeleteSelected}>
                {t('annotateDelete')}
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || annotations.length === 0} onClick={() => void handleExport()}>
                {t('annotateExport')}
              </button>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '8px' }}>{t('annotateHint')}</div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '8px', fontSize: '12px' }}>
              {tool === 'redact' && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  {t('annotateRedactColor')}
                  <select className="select select-sm" style={{ width: 'auto' }} value={redactColor} onChange={e => setRedactColor(e.target.value as '#000000' | '#ffffff')}>
                    <option value="#000000">{t('redactBlack')}</option>
                    <option value="#ffffff">{t('redactWhite')}</option>
                  </select>
                </label>
              )}
              {tool === 'text' && (
                <>
                  <input className="input input-sm" style={{ width: '220px' }} value={textInput}
                    onChange={e => setTextInput(e.target.value)} placeholder={t('annotateTextLabel')} />
                  <input className="input input-sm" type="number" min={8} max={48} style={{ width: '70px' }}
                    value={fontSize} onChange={e => setFontSize(Number(e.target.value))} aria-label={t('annotateFontSize')} />
                  <input type="color" value={textColor} onChange={e => setTextColor(e.target.value)} aria-label={t('sigColor')} />
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!textInput.trim()} onClick={handleAddText}>
                    {t('annotateToolText')}
                  </button>
                </>
              )}
              <span style={{ marginLeft: 'auto' }}>{pageIndex + 1} / {pageCount} · {currentAnnotations.length}</span>
            </div>

            <div style={{ textAlign: 'center', background: 'var(--bg-muted)', borderRadius: '8px', padding: '12px', overflow: 'auto' }}>
              <div
                ref={stageRef}
                className="annotate-stage"
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onPointerCancel={handleStagePointerUp}
                style={{ cursor: tool === 'redact' ? 'crosshair' : 'default' }}
              >
                {currentImage && <img src={`data:image/png;base64,${currentImage}`} alt={`第 ${pageIndex + 1} 页`} draggable={false} />}
                {currentAnnotations.map(item => (
                  <div
                    key={item.id}
                    className={`annotate-item ${selectedId === item.id ? 'selected' : ''} annotate-item-${item.type}`}
                    style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.width * 100}%`, height: `${item.height * 100}%` }}
                    onPointerDown={e => startItemDrag(e, item, 'move')}
                  >
                    {item.type === 'image' && <img src={item.imagePngBase64} alt={t('sigLibrary')} draggable={false} />}
                    {item.type === 'text' && (
                      <span style={{ color: item.color, fontSize: `${item.fontSize * 1.4}px`, fontWeight: 500 }}>
                        {item.text}
                      </span>
                    )}
                    {selectedId === item.id && (
                      <span
                        className="annotate-resize-handle"
                        onPointerDown={e => startItemDrag(e, item, 'resize')}
                      />
                    )}
                  </div>
                ))}
                {draftRect && (
                  <div
                    className="annotate-draft"
                    style={{
                      left: `${draftRect.x * 100}%`, top: `${draftRect.y * 100}%`,
                      width: `${draftRect.width * 100}%`, height: `${draftRect.height * 100}%`,
                      background: redactColor
                    }}
                  />
                )}
              </div>
            </div>

            {error && <div style={{ color: 'var(--color-error)', fontSize: '13px', marginTop: '10px' }}>{error}</div>}
            {outputPath && (
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '10px', wordBreak: 'break-all' }}>
                {t('annotateDone', { path: outputPath })}
                <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '8px' }}
                  onClick={() => window.electronAPI?.showItemInFolder(outputPath)}>{t('openFolder')}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {sigModalOpen && (
        <SignaturePadModal
          onClose={() => setSigModalOpen(false)}
          onSelect={(dataUrl) => {
            setSigModalOpen(false);
            if (!filePath) return;
            addItem({
              id: nextId(), type: 'image', pageIndex,
              x: 0.58, y: 0.78, width: 0.32, height: 0.1,
              imagePngBase64: dataUrl
            });
          }}
        />
      )}
    </div>
  );
};

export default PdfAnnotateView;
