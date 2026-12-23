import React, { useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import DocStatsView from './DocStatsView';
import DocSplitMergeView from './DocSplitMergeView';
import DocDiffView from './DocDiffView';
import OcrView from './OcrView';

type DocToolsTab = 'diff' | 'split' | 'stats' | 'ocr';

interface DocToolsViewProps {
  /** 打开预览校对态（复用 PreviewModal 编辑模式） */
  onOpenProofread: (filePath: string, fileName: string, lowConfidenceLines: number[]) => void;
  /** 全局拖拽进入的路径 */
  externalPaths?: string[];
}

/** v2.7 阶段 4：侧边栏「文档工具」统一入口，聚合对比 / 拆合 / 字数统计 / OCR 校对 */
const DocToolsView: React.FC<DocToolsViewProps> = ({ onOpenProofread, externalPaths }) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<DocToolsTab>('diff');

  const tabs: { key: DocToolsTab; label: string }[] = [
    { key: 'diff', label: t('docToolsTabDiff') },
    { key: 'split', label: t('docToolsTabSplit') },
    { key: 'stats', label: t('docToolsTabStats') },
    { key: 'ocr', label: t('ocrProofreadTab') }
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
    </div>
  );
};

export default DocToolsView;
