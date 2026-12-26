import React, { Suspense, useState } from 'react';
import { MENU_GROUPS, SubTab } from './pdf-tools/types';
import { usePdfToolboxState } from './pdf-tools/usePdfToolboxState';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

const MergePanel = React.lazy(() => import('./pdf-tools/MergePanel'));
const SplitPanel = React.lazy(() => import('./pdf-tools/SplitPanel'));
const WatermarkPanel = React.lazy(() => import('./pdf-tools/WatermarkPanel'));
const MetadataPanel = React.lazy(() => import('./pdf-tools/MetadataPanel'));
const OutlineSplitPanel = React.lazy(() => import('./pdf-tools/OutlineSplitPanel'));
const ToImagesPanel = React.lazy(() => import('./pdf-tools/ToImagesPanel'));
const SecurityPanel = React.lazy(() => import('./pdf-tools/SecurityPanel'));
const PipelinePanel = React.lazy(() => import('./pdf-tools/PipelinePanel'));
const ImagesToPdfPanel = React.lazy(() => import('./pdf-tools/ImagesToPdfPanel'));
const CompressPanel = React.lazy(() => import('./pdf-tools/CompressPanel'));
const PageNumbersPanel = React.lazy(() => import('./pdf-tools/PageNumbersPanel'));
const BookmarksPanel = React.lazy(() => import('./pdf-tools/BookmarksPanel'));
const PageNormalizePanel = React.lazy(() => import('./pdf-tools/PageNormalizePanel'));
const FormPanel = React.lazy(() => import('./pdf-tools/FormPanel'));
const VisualDiffPanel = React.lazy(() => import('./pdf-tools/VisualDiffPanel'));
const AnnotationsPanel = React.lazy(() => import('./pdf-tools/AnnotationsPanel'));
const BatesPanel = React.lazy(() => import('./pdf-tools/BatesPanel'));
const SheetComposerPanel = React.lazy(() => import('./pdf-tools/SheetComposerPanel'));
const CoverTocPanel = React.lazy(() => import('./pdf-tools/CoverTocPanel'));
const PdfAnalyzerPanel = React.lazy(() => import('./pdf-tools/PdfAnalyzerPanel'));
const SideBySidePanel = React.lazy(() => import('./pdf-tools/SideBySidePanel'));
const SeamStampPanel = React.lazy(() => import('./pdf-tools/SeamStampPanel'));
const NUpPanel = React.lazy(() => import('./pdf-tools/NUpPanel'));
const BookletPanel = React.lazy(() => import('./pdf-tools/BookletPanel'));
const PdfOrganizer = React.lazy(() => import('./PdfOrganizer'));
const PdfAnnotateView = React.lazy(() => import('./PdfAnnotateView'));

interface PdfToolboxViewProps {
  /** v3.3 命令面板直达子标签（受控） */
  subTab?: SubTab;
  onSubTabChange?: (next: SubTab) => void;
  /** v3.4 命令面板直达并载入指定 Recipe */
  recipeToLoad?: string;
  onRecipeLoaded?: () => void;
  /** v3.7 阶段 3：跨工具「继续处理」一次性预填路径（由 App 注入，消费后回调清空） */
  pendingInputPath?: string;
  pendingInputRole?: 'left' | 'right';
  onConsumePendingInput?: () => void;
}

/** PDF 工具箱：v5.3 阶段 1 模块化瘦身（状态逻辑收敛至 pdf-tools/usePdfToolboxState.ts） */
const PdfToolboxView: React.FC<PdfToolboxViewProps> = ({
  subTab: controlledSubTab, onSubTabChange, recipeToLoad, onRecipeLoaded,
  pendingInputPath, pendingInputRole, onConsumePendingInput
}) => {
  const [localSubTab, setLocalSubTab] = useState<SubTab>('merge');
  const subTab = controlledSubTab ?? localSubTab;
  const setSubTab = (next: SubTab) => {
    setLocalSubTab(next);
    onSubTabChange?.(next);
  };

  const { t, ctx, error, outputs, standalonePath, resetOnTabSwitch } = usePdfToolboxState({
    subTab, setSubTab, recipeToLoad, onRecipeLoaded, pendingInputPath, pendingInputRole, onConsumePendingInput
  });

  const renderPanel = (): React.ReactNode => {
    switch (subTab) {
      case 'merge': return <MergePanel ctx={ctx} />;
      case 'split': return <SplitPanel ctx={ctx} />;
      case 'watermark': return <WatermarkPanel ctx={ctx} />;
      case 'metadata': return <MetadataPanel ctx={ctx} />;
      case 'outline': return <OutlineSplitPanel ctx={ctx} />;
      case 'images': return <ToImagesPanel ctx={ctx} />;
      case 'organize': return <PdfOrganizer initialPath={standalonePath?.subTab === 'organize' ? standalonePath.path : undefined} />;
      case 'annotate': return <PdfAnnotateView initialPath={standalonePath?.subTab === 'annotate' ? standalonePath.path : undefined} />;
      case 'security': return <SecurityPanel ctx={ctx} />;
      case 'pipeline': return <PipelinePanel ctx={ctx} />;
      case 'images-to-pdf': return <ImagesToPdfPanel ctx={ctx} />;
      case 'compress': return <CompressPanel ctx={ctx} />;
      case 'page-numbers': return <PageNumbersPanel ctx={ctx} />;
      case 'nup': return <NUpPanel ctx={ctx} />;
      case 'booklet': return <BookletPanel ctx={ctx} />;
      case 'bookmarks': return <BookmarksPanel ctx={ctx} />;
      case 'normalize': return <PageNormalizePanel ctx={ctx} />;
      case 'form': return <FormPanel initialPath={standalonePath?.subTab === 'form' ? standalonePath.path : undefined} />;
      case 'visual-diff': return (
        <VisualDiffPanel
          initialLeftPath={standalonePath?.subTab === 'visual-diff' && standalonePath.role !== 'right' ? standalonePath.path : undefined}
          initialRightPath={standalonePath?.subTab === 'visual-diff' && standalonePath.role === 'right' ? standalonePath.path : undefined}
        />
      );
      case 'annotations': return <AnnotationsPanel />;
      case 'bates': return <BatesPanel />;
      case 'sheet-composer': return <SheetComposerPanel />;
      case 'cover-toc': return <CoverTocPanel initialPath={standalonePath?.subTab === 'cover-toc' ? standalonePath.path : undefined} />;
      case 'analyzer': return <PdfAnalyzerPanel initialPath={standalonePath?.subTab === 'analyzer' ? standalonePath.path : undefined} />;
      case 'side-by-side': return (
        <SideBySidePanel
          initialLeftPath={standalonePath?.subTab === 'side-by-side' && standalonePath.role !== 'right' ? standalonePath.path : undefined}
          initialRightPath={standalonePath?.subTab === 'side-by-side' && standalonePath.role === 'right' ? standalonePath.path : undefined}
        />
      );
      case 'seam-stamp': return <SeamStampPanel pendingInputPath={standalonePath?.subTab === 'seam-stamp' ? standalonePath.path : undefined} />;
      default: return null;
    }
  };

  // v5.2：工具箱左侧搜索过滤与常用星标置顶
  const [menuFilter, setMenuFilter] = useState('');
  const [pinnedPdf, setPinnedPdf] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('fcd:pinned:pdf');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const togglePinPdf = (val: string) => {
    setPinnedPdf(prev => {
      const next = prev.includes(val) ? prev.filter(v => v !== val) : [...prev, val];
      try { localStorage.setItem('fcd:pinned:pdf', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const allPdfItems = MENU_GROUPS.flatMap(g => g.items);
  const filterNorm = menuFilter.trim().toLowerCase();
  const matchesPdfItem = (item: { value: SubTab; key: Parameters<typeof t>[0] }) =>
    !filterNorm || t(item.key).toLowerCase().includes(filterNorm) || item.value.toLowerCase().includes(filterNorm);
  const pinnedPdfItems = allPdfItems.filter(item => pinnedPdf.includes(item.value) && matchesPdfItem(item));

  const renderMenuItem = (item: { value: SubTab; key: Parameters<typeof t>[0] }) => {
    const pinned = pinnedPdf.includes(item.value);
    return (
      <div key={item.value} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === item.value}
          className={`toolbox-menu-item ${subTab === item.value ? 'active' : ''}`}
          style={{ flex: 1 }}
          onClick={() => {
            setSubTab(item.value);
            resetOnTabSwitch();
          }}
        >{t(item.key)}</button>
        <button
          type="button"
          title={pinned ? t('toolboxUnpinTool') : t('toolboxPinTool')}
          aria-label={pinned ? t('toolboxUnpinTool') : t('toolboxPinTool')}
          onClick={() => togglePinPdf(item.value)}
          style={{
            background: 'transparent', border: 'none', cursor: 'pointer', padding: '2px 4px',
            fontSize: 12, color: pinned ? 'var(--color-primary)' : 'var(--text-muted)', opacity: pinned ? 1 : 0.45
          }}
        >{pinned ? '★' : '☆'}</button>
      </div>
    );
  };

  return (
    <div className="toolbox-layout">
      <div className="toolbox-menu" role="tablist" aria-label={t('tabPdfToolbox')}>
        <div style={{ padding: '0 4px 8px' }}>
          <input
            className="input"
            type="search"
            style={{ width: '100%', fontSize: 12, padding: '5px 8px' }}
            placeholder={t('toolboxFilterPlaceholder')}
            value={menuFilter}
            onChange={e => setMenuFilter(e.target.value)}
          />
        </div>
        {pinnedPdfItems.length > 0 && (
          <div>
            <div className="toolbox-group-title">{t('toolboxPinnedGroup')}</div>
            {pinnedPdfItems.map(renderMenuItem)}
          </div>
        )}
        {MENU_GROUPS.map(group => {
          const visible = group.items.filter(matchesPdfItem);
          if (visible.length === 0) return null;
          return (
            <div key={group.titleKey}>
              <div className="toolbox-group-title">{t(group.titleKey)}</div>
              {visible.map(renderMenuItem)}
            </div>
          );
        })}
      </div>

      <div className="toolbox-panel" role="tabpanel">
        <Suspense fallback={<div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>…</div>}>
          {renderPanel()}
        </Suspense>
        <ToolOutputBanner t={t} error={error} outputs={outputs} />
      </div>
    </div>
  );
};

export default PdfToolboxView;
