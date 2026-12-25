import React, { useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import DocStatsView from './DocStatsView';
import DocSplitMergeView from './DocSplitMergeView';
import DocDiffView from './DocDiffView';
import OcrView from './OcrView';
import AssetExtractView from './AssetExtractView';
import MailMergeView from './MailMergeView';
import DocSearchView from './DocSearchView';

export type DocToolsTab = 'diff' | 'split' | 'stats' | 'ocr' | 'assets' | 'mailmerge' | 'docsearch';

interface DocToolsViewProps {
  /** 打开预览校对态（复用 PreviewModal 编辑模式） */
  onOpenProofread: (filePath: string, fileName: string, lowConfidenceLines: number[]) => void;
  /** 全局拖拽进入的路径 */
  externalPaths?: string[];
  /** v3.3 命令面板直达子标签（受控） */
  tab?: DocToolsTab;
  onTabChange?: (next: DocToolsTab) => void;
}

/** v2.7 阶段 4：侧边栏「文档工具」统一入口，聚合对比 / 拆合 / 字数统计 / OCR 校对 */
const DocToolsView: React.FC<DocToolsViewProps> = ({ onOpenProofread, externalPaths, tab: controlledTab, onTabChange }) => {
  const { t } = useTranslation();
  const [localTab, setLocalTab] = useState<DocToolsTab>('diff');
  const tab = controlledTab ?? localTab;
  const setTab = (next: DocToolsTab) => { setLocalTab(next); onTabChange?.(next); };

  const tabs: { key: DocToolsTab; label: string }[] = [
    { key: 'diff', label: t('docToolsTabDiff') },
    { key: 'split', label: t('docToolsTabSplit') },
    { key: 'stats', label: t('docToolsTabStats') },
    { key: 'ocr', label: t('ocrProofreadTab') },
    { key: 'assets', label: t('assetExtractTitle') },
    { key: 'mailmerge', label: t('docToolsTabMailMerge') },
    { key: 'docsearch', label: t('docToolsTabDocSearch') }
  ];

  return (
    <div>
      <div className="tabs" role="tablist">
        {tabs.map(item => (
          <div
            key={item.key}
            role="tab"
            aria-selected={tab === item.key}
            className={`tab ${tab === item.key ? 'active' : ''}`}
            onClick={() => setTab(item.key)}
          >{item.label}</div>
        ))}
      </div>
      {tab === 'diff' && <DocDiffView externalPaths={externalPaths} />}
      {tab === 'split' && <DocSplitMergeView externalPaths={externalPaths} />}
      {tab === 'stats' && <DocStatsView externalPaths={externalPaths} />}
      {tab === 'ocr' && <OcrView onOpenProofread={onOpenProofread} externalPaths={externalPaths} />}
      {tab === 'assets' && <AssetExtractView externalPaths={externalPaths} />}
      {tab === 'mailmerge' && <MailMergeView externalPaths={externalPaths} />}
      {tab === 'docsearch' && <DocSearchView externalPaths={externalPaths} />}
    </div>
  );
};

export default DocToolsView;
