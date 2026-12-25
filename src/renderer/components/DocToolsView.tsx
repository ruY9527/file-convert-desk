import React, { Suspense, useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';

const DocStatsView = React.lazy(() => import('./DocStatsView'));
const DocSplitMergeView = React.lazy(() => import('./DocSplitMergeView'));
const DocDiffView = React.lazy(() => import('./DocDiffView'));
const OcrView = React.lazy(() => import('./OcrView'));
const AssetExtractView = React.lazy(() => import('./AssetExtractView'));
const MailMergeView = React.lazy(() => import('./MailMergeView'));
const DocSearchView = React.lazy(() => import('./DocSearchView'));
const TableWorkbenchView = React.lazy(() => import('./TableWorkbenchView'));
const ImageBatchView = React.lazy(() => import('./ImageBatchView'));
const FileOrganizeView = React.lazy(() => import('./FileOrganizeView'));
const BookBuilderView = React.lazy(() => import('./BookBuilderView'));
const PreflightView = React.lazy(() => import('./PreflightView'));
const DeliveryCenterView = React.lazy(() => import('./DeliveryCenterView'));
const TablePrivacyView = React.lazy(() => import('./TablePrivacyView'));
const TextCleanerView = React.lazy(() => import('./TextCleanerView'));
const DataDiffAndSiteView = React.lazy(() => import('./DataDiffAndSiteView'));
const ContactSheetView = React.lazy(() => import('./ContactSheetView'));

export type DocToolsTab =
  | 'diff'
  | 'split'
  | 'stats'
  | 'ocr'
  | 'assets'
  | 'mailmerge'
  | 'docsearch'
  | 'tables'
  | 'imagebatch'
  | 'organize'
  | 'bookbuilder'
  | 'preflight'
  | 'delivery'
  | 'tableprivacy'
  | 'textcleaner'
  | 'datasite'
  | 'contactsheet';

interface DocToolsViewProps {
  /** 打开预览校对态（复用 PreviewModal 编辑模式） */
  onOpenProofread: (filePath: string, fileName: string, lowConfidenceLines: number[]) => void;
  /** 全局拖拽进入的路径 */
  externalPaths?: string[];
  /** v3.3 命令面板直达子标签（受控） */
  tab?: DocToolsTab;
  onTabChange?: (next: DocToolsTab) => void;
  /** v3.7 阶段 3：工作流接力预填路径消费后回调（由 App 清空一次性 pendingInput） */
  onExternalPathsConsumed?: () => void;
}

const DOC_TOOL_GROUPS: {
  titleKey: 'docToolsGroupText' | 'docToolsGroupData' | 'docToolsGroupMedia';
  items: { key: DocToolsTab; labelKey: string }[];
}[] = [
  {
    titleKey: 'docToolsGroupText',
    items: [
      { key: 'diff', labelKey: 'docToolsTabDiff' },
      { key: 'split', labelKey: 'docToolsTabSplit' },
      { key: 'stats', labelKey: 'docToolsTabStats' },
      { key: 'docsearch', labelKey: 'docToolsTabDocSearch' },
      { key: 'organize', labelKey: 'docToolsTabOrganize' },
      { key: 'preflight', labelKey: 'docToolsTabPreflight' },
      { key: 'textcleaner', labelKey: 'docToolsTabTextCleaner' },
      { key: 'delivery', labelKey: 'docToolsTabDelivery' }
    ]
  },
  {
    titleKey: 'docToolsGroupData',
    items: [
      { key: 'mailmerge', labelKey: 'docToolsTabMailMerge' },
      { key: 'tables', labelKey: 'docToolsTabTables' },
      { key: 'tableprivacy', labelKey: 'docToolsTabTablePrivacy' },
      { key: 'datasite', labelKey: 'docToolsTabDataSite' },
      { key: 'bookbuilder', labelKey: 'docToolsTabBookBuilder' }
    ]
  },
  {
    titleKey: 'docToolsGroupMedia',
    items: [
      { key: 'ocr', labelKey: 'ocrProofreadTab' },
      { key: 'assets', labelKey: 'assetExtractTitle' },
      { key: 'imagebatch', labelKey: 'docToolsTabImageBatch' },
      { key: 'contactsheet', labelKey: 'docToolsTabContactSheet' }
    ]
  }
];

/** v3.6 阶段 3：文档工具箱升级为左侧 3 组导航（复用 toolbox-layout，避免顶部标签拥挤） */
const DocToolsView: React.FC<DocToolsViewProps> = ({ onOpenProofread, externalPaths, tab: controlledTab, onTabChange, onExternalPathsConsumed }) => {
  const { t } = useTranslation();
  const [localTab, setLocalTab] = useState<DocToolsTab>('diff');
  const tab = controlledTab ?? localTab;
  const setTab = (next: DocToolsTab) => { setLocalTab(next); onTabChange?.(next); };
  // v3.7 阶段 3：把一次性 externalPaths 绑定到当前子标签，懒加载子面板挂载期间路径不丢失
  const [pendingForTab, setPendingForTab] = useState<{ tab: DocToolsTab; paths: string[] } | null>(null);
  useEffect(() => {
    if (!externalPaths || externalPaths.length === 0) return;
    setPendingForTab({ tab, paths: externalPaths });
    onExternalPathsConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPaths, tab]);
  const effectivePaths = pendingForTab && pendingForTab.tab === tab ? pendingForTab.paths : undefined;

  const renderPanel = (): React.ReactNode => {
    switch (tab) {
      case 'diff': return <DocDiffView externalPaths={effectivePaths} />;
      case 'split': return <DocSplitMergeView externalPaths={effectivePaths} />;
      case 'stats': return <DocStatsView externalPaths={effectivePaths} />;
      case 'ocr': return <OcrView onOpenProofread={onOpenProofread} externalPaths={effectivePaths} />;
      case 'assets': return <AssetExtractView externalPaths={effectivePaths} />;
      case 'mailmerge': return <MailMergeView externalPaths={effectivePaths} />;
      case 'docsearch': return <DocSearchView externalPaths={effectivePaths} />;
      case 'tables': return <TableWorkbenchView externalPaths={effectivePaths} />;
      case 'imagebatch': return <ImageBatchView externalPaths={effectivePaths} />;
      case 'organize': return <FileOrganizeView externalPaths={effectivePaths} />;
      case 'bookbuilder': return <BookBuilderView externalPaths={effectivePaths} />;
      case 'preflight': return <PreflightView externalPaths={effectivePaths} />;
      case 'delivery': return <DeliveryCenterView externalPaths={effectivePaths} />;
      case 'tableprivacy': return <TablePrivacyView externalPaths={effectivePaths} />;
      case 'textcleaner': return <TextCleanerView externalPaths={effectivePaths} />;
      case 'datasite': return <DataDiffAndSiteView externalPaths={effectivePaths} />;
      case 'contactsheet': return <ContactSheetView externalPaths={effectivePaths} />;
      default: return null;
    }
  };

  return (
    <div className="toolbox-layout">
      <div className="toolbox-menu" role="tablist" aria-label={t('navDocTools')}>
        {DOC_TOOL_GROUPS.map(group => (
          <div key={group.titleKey}>
            <div className="toolbox-group-title">{t(group.titleKey)}</div>
            {group.items.map(item => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                className={`toolbox-menu-item ${tab === item.key ? 'active' : ''}`}
                onClick={() => setTab(item.key)}
              >
                {t(item.labelKey as Parameters<typeof t>[0])}
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="toolbox-panel" role="tabpanel">
        <Suspense fallback={<div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>…</div>}>
          {renderPanel()}
        </Suspense>
      </div>
    </div>
  );
};

export default DocToolsView;
