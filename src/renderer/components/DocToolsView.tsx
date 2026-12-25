import React, { Suspense, useState } from 'react';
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

export type DocToolsTab =
  | 'diff'
  | 'split'
  | 'stats'
  | 'ocr'
  | 'assets'
  | 'mailmerge'
  | 'docsearch'
  | 'tables'
  | 'imagebatch';

interface DocToolsViewProps {
  /** 打开预览校对态（复用 PreviewModal 编辑模式） */
  onOpenProofread: (filePath: string, fileName: string, lowConfidenceLines: number[]) => void;
  /** 全局拖拽进入的路径 */
  externalPaths?: string[];
  /** v3.3 命令面板直达子标签（受控） */
  tab?: DocToolsTab;
  onTabChange?: (next: DocToolsTab) => void;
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
      { key: 'docsearch', labelKey: 'docToolsTabDocSearch' }
    ]
  },
  {
    titleKey: 'docToolsGroupData',
    items: [
      { key: 'mailmerge', labelKey: 'docToolsTabMailMerge' },
      { key: 'tables', labelKey: 'docToolsTabTables' }
    ]
  },
  {
    titleKey: 'docToolsGroupMedia',
    items: [
      { key: 'ocr', labelKey: 'ocrProofreadTab' },
      { key: 'assets', labelKey: 'assetExtractTitle' },
      { key: 'imagebatch', labelKey: 'docToolsTabImageBatch' }
    ]
  }
];

/** v3.6 阶段 3：文档工具箱升级为左侧 3 组导航（复用 toolbox-layout，避免顶部标签拥挤） */
const DocToolsView: React.FC<DocToolsViewProps> = ({ onOpenProofread, externalPaths, tab: controlledTab, onTabChange }) => {
  const { t } = useTranslation();
  const [localTab, setLocalTab] = useState<DocToolsTab>('diff');
  const tab = controlledTab ?? localTab;
  const setTab = (next: DocToolsTab) => { setLocalTab(next); onTabChange?.(next); };

  const renderPanel = (): React.ReactNode => {
    switch (tab) {
      case 'diff': return <DocDiffView externalPaths={externalPaths} />;
      case 'split': return <DocSplitMergeView externalPaths={externalPaths} />;
      case 'stats': return <DocStatsView externalPaths={externalPaths} />;
      case 'ocr': return <OcrView onOpenProofread={onOpenProofread} externalPaths={externalPaths} />;
      case 'assets': return <AssetExtractView externalPaths={externalPaths} />;
      case 'mailmerge': return <MailMergeView externalPaths={externalPaths} />;
      case 'docsearch': return <DocSearchView externalPaths={externalPaths} />;
      case 'tables': return <TableWorkbenchView externalPaths={externalPaths} />;
      case 'imagebatch': return <ImageBatchView externalPaths={externalPaths} />;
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
