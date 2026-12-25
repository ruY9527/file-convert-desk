import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PageSpec } from '../../types';
import { useTranslation } from '../../i18n/I18nProvider';

interface PdfOrganizerProps {
  onDone?: (outputs: string[]) => void;
  /** v3.7 阶段 3：由「继续处理」预填的 PDF 路径（自动加载） */
  initialPath?: string;
}

interface Thumb {
  data: string;
  width: number;
  height: number;
}

const THUMB_CONCURRENCY = 3;

/** PDF 页面可视化整理器：低分辨率懒加载缩略图 + 原生拖拽排序 + 旋转/删除/反选 */
const PdfOrganizer: React.FC<PdfOrganizerProps> = ({ onDone, initialPath }) => {
  const { t } = useTranslation();
  const [filePath, setFilePath] = useState('');
  const [pages, setPages] = useState<PageSpec[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [thumbs, setThumbs] = useState<Map<number, Thumb>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [blankNotice, setBlankNotice] = useState<string | null>(null);

  const cardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);
  const requestedRef = useRef<Set<number>>(new Set());
  const queueRef = useRef<number[]>([]);
  const activeRef = useRef(0);
  const dragSourceRef = useRef<number | null>(null);

  const loadThumb = useCallback(async (sourceIndex: number) => {
    if (!window.electronAPI) return;
    activeRef.current += 1;
    try {
      const list = await window.electronAPI.pdfThumbnails(filePath, [sourceIndex], 0.35);
      if (list.length > 0) {
        setThumbs(prev => {
          const next = new Map(prev);
          next.set(sourceIndex, { data: list[0].data, width: list[0].width, height: list[0].height });
          return next;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      activeRef.current -= 1;
      pump();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  const pump = useCallback(() => {
    while (activeRef.current < THUMB_CONCURRENCY && queueRef.current.length > 0) {
      const index = queueRef.current.shift()!;
      void loadThumb(index);
    }
  }, [loadThumb]);

  /** 仅在切换文件时重置缩略图缓存与请求状态；删页/排序绝不触发清空 */
  useEffect(() => {
    requestedRef.current = new Set();
    queueRef.current = [];
    activeRef.current = 0;
    setThumbs(new Map());
  }, [filePath]);

  /** 仅观察尚未请求过的新节点，已缓存缩略图保持不变 */
  useEffect(() => {
    if (!filePath || pages.length === 0 || !window.electronAPI) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const sourceIndex = Number((entry.target as HTMLElement).dataset.sourceIndex);
        observer.unobserve(entry.target);
        if (requestedRef.current.has(sourceIndex)) continue;
        requestedRef.current.add(sourceIndex);
        queueRef.current.push(sourceIndex);
        pump();
      }
    }, { rootMargin: '200px' });

    observerRef.current = observer;
    cardRefs.current.forEach(node => {
      const sourceIndex = Number(node.dataset.sourceIndex);
      if (!requestedRef.current.has(sourceIndex)) observer.observe(node);
    });
    return () => { observer.disconnect(); observerRef.current = null; };
  }, [filePath, pages.length, pump]);

  const openPdf = async (pdf: string) => {
    if (!window.electronAPI) return;
    setError(null);
    setOutputs([]);
    setBusy(true);
    try {
      // 分批探测页数（每批 32 页），不一次性加载全部缩略图
      const total = await probePageCount(pdf);
      if (total === 0) throw new Error('无法读取 PDF 页面');
      setFilePath(pdf);
      setPages(Array.from({ length: total }, (_, i) => ({ sourceIndex: i, rotation: 0 })));
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    if (!window.electronAPI) return;
    const paths = await window.electronAPI.selectFiles();
    const pdf = paths.find(p => p.toLowerCase().endsWith('.pdf'));
    if (!pdf) {
      if (paths.length > 0) setError('请选择 PDF 文件');
      return;
    }
    await openPdf(pdf);
  };

  // v3.7 阶段 3：「继续处理」预填路径自动加载
  useEffect(() => {
    if (initialPath && /\.pdf$/i.test(initialPath)) void openPdf(initialPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPath]);

  const rotate = (sourceIndex: number, delta: -90 | 90 | 180) => {
    const targets = selected.has(sourceIndex) ? selected : new Set([sourceIndex]);
    setPages(prev => prev.map(spec =>
      targets.has(spec.sourceIndex)
        ? { ...spec, rotation: ((((spec.rotation + delta) % 360) + 360) % 360) as 0 | 90 | 180 | 270 }
        : spec
    ));
  };

  const toggleDeleted = (sourceIndex: number) => {
    const targets = selected.has(sourceIndex) ? selected : new Set([sourceIndex]);
    setPages(prev => prev.map(spec =>
      targets.has(spec.sourceIndex) ? { ...spec, deleted: !spec.deleted } : spec
    ));
  };

  const toggleSelected = (sourceIndex: number) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(sourceIndex)) next.delete(sourceIndex);
      else next.add(sourceIndex);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(pages.map(p => p.sourceIndex)));
  const invertSelection = () => setSelected(prev =>
    new Set(pages.map(p => p.sourceIndex).filter(i => !prev.has(i)))
  );
  const reset = () => {
    setPages(prev => prev.map(spec => ({ sourceIndex: spec.sourceIndex, rotation: 0 })));
    setSelected(new Set());
  };

  const onDrop = (targetIndex: number) => {
    const sourceIndex = dragSourceRef.current;
    dragSourceRef.current = null;
    if (sourceIndex === null || sourceIndex === targetIndex) return;
    setPages(prev => {
      const next = [...prev];
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const exportPages = async () => {
    if (!window.electronAPI || !filePath) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (!dir) return;
    const base = filePath.split(/[\\/]/).pop()?.replace(/\.pdf$/i, '') || 'document';
    const out = `${dir.replace(/[\\/]$/, '')}/${base}-organized.pdf`;
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      const result = await window.electronAPI.pdfOrganize(filePath, out, pages);
      setOutputs([result]);
      onDone?.([result]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const detectBlank = async () => {
    if (!window.electronAPI || !filePath) return;
    setBusy(true);
    setError(null);
    setBlankNotice(null);
    try {
      const blank = await window.electronAPI.pdfDetectBlank(filePath);
      const blankSet = new Set(blank);
      // 仅高亮勾选疑似空白页，绝不自动删除，必须由用户确认
      setSelected(blankSet);
      setBlankNotice(blank.length > 0 ? t('pdfBlankDetectResult', { n: blank.length }) : t('pdfBlankDetectNone'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const keptCount = pages.filter(p => !p.deleted).length;

  return (
    <div className="settings-section">
      <div className="settings-title">{t('pdfOrganizerTitle')}</div>
      <div className="settings-group" style={{ marginBottom: '10px', alignItems: 'center' }}>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={pickFile}>
          {t('pdfSelectSingle')}
        </button>
        {filePath && <span style={{ fontSize: '12px', color: 'var(--text-muted)', wordBreak: 'break-all' }}>{filePath}</span>}
      </div>

      {pages.length > 0 && (
        <>
          <div className="settings-group" style={{ marginBottom: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={selectAll}>{t('pdfOrganizerSelectAll')}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={invertSelection}>{t('pdfOrganizerInvert')}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelected(new Set())}>{t('pdfOrganizerClearSelection')}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={reset}>{t('pdfOrganizerReset')}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={detectBlank}>{t('pdfBlankDetectRun')}</button>
          </div>
          {blankNotice && <div style={{ fontSize: '12px', color: 'var(--color-warning)', marginBottom: '10px' }}>{blankNotice}</div>}
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '10px' }}>
            {t('pdfOrganizerCount', { total: pages.length, kept: keptCount })}
          </div>

          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
            gap: '10px', maxHeight: '440px', overflowY: 'auto', padding: '4px'
          }}>
            {pages.map((spec, index) => {
              const thumb = thumbs.get(spec.sourceIndex);
              return (
                <div
                  key={spec.sourceIndex}
                  data-source-index={spec.sourceIndex}
                  ref={node => { if (node) cardRefs.current.set(spec.sourceIndex, node); else cardRefs.current.delete(spec.sourceIndex); }}
                  draggable
                  onDragStart={() => { dragSourceRef.current = index; }}
                  onDragOver={e => e.preventDefault()}
                  onDrop={() => onDrop(index)}
                  style={{
                    border: '1px solid ' + (selected.has(spec.sourceIndex) ? 'var(--primary-color)' : 'var(--border-color)'),
                    borderRadius: '6px', padding: '6px', textAlign: 'center',
                    opacity: spec.deleted ? 0.45 : 1, cursor: 'grab',
                    background: 'var(--bg-surface)'
                  }}
                >
                  <div style={{ height: '130px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-muted)', overflow: 'hidden' }}
                    onClick={() => toggleSelected(spec.sourceIndex)}>
                    {thumb ? (
                      <img
                        src={`data:image/png;base64,${thumb.data}`}
                        alt={`${spec.sourceIndex + 1}`}
                        style={{ maxWidth: '100%', maxHeight: '100%', transform: `rotate(${spec.rotation}deg)` }}
                      />
                    ) : <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>#{spec.sourceIndex + 1}</span>}
                  </div>
                  <div style={{ fontSize: '11px', marginTop: '4px' }}>#{spec.sourceIndex + 1}</div>
                  <div style={{ display: 'flex', gap: '2px', justifyContent: 'center', marginTop: '4px' }}>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ padding: '0 6px', fontSize: '11px' }} onClick={() => rotate(spec.sourceIndex, -90)} title="左旋 90°">↺</button>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ padding: '0 6px', fontSize: '11px' }} onClick={() => rotate(spec.sourceIndex, 90)} title="右旋 90°">↻</button>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ padding: '0 6px', fontSize: '11px' }} onClick={() => rotate(spec.sourceIndex, 180)} title="旋转 180°">180°</button>
                  </div>
                  <div style={{ marginTop: '4px' }}>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ width: '100%', padding: '4px 6px' }} onClick={() => toggleDeleted(spec.sourceIndex)}>
                      {spec.deleted ? t('pdfOrganizerRestore') : t('remove')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <button type="button" className="btn btn-primary" style={{ marginTop: '12px' }}
            disabled={busy || keptCount === 0} onClick={exportPages}>
            {t('pdfOrganizerExport')}
          </button>
        </>
      )}

      {error && <div style={{ marginTop: '10px', color: 'var(--color-error)', fontSize: '13px' }}>{error}</div>}
      {outputs.length > 0 && (
        <div style={{ marginTop: '10px', fontSize: '13px' }}>
          {t('pdfToolboxDone', { count: outputs.length })}：{outputs[0]}
          <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '8px' }}
            onClick={() => window.electronAPI?.showItemInFolder(outputs[0])}>{t('openFolder')}</button>
        </div>
      )}
    </div>
  );
};

/** 分批探测 PDF 总页数：每批 32 个索引请求缩略图，直到某批返回 0 项 */
async function probePageCount(filePath: string): Promise<number> {
  const api = window.electronAPI!;
  let total = 0;
  const batch = 32;
  for (;;) {
    const indices = Array.from({ length: batch }, (_, i) => total + i);
    const res = await api.pdfThumbnails(filePath, indices, 0.1);
    if (res.length === 0) break;
    total += res.length;
    if (res.length < batch) break;
  }
  return total;
}

export default PdfOrganizer;
