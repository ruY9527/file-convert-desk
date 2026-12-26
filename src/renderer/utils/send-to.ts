/**
 * v3.7 阶段 3：跨工具「继续处理 ▾」（Send To）工作流接力。
 * 按输出文件扩展名推荐下一步动作；纯函数，便于单测。
 * target 与 App 的导航状态对应：pdf-toolbox 子标签、doc-tools 子标签或转换主页面。
 */
import type { TranslationKey } from '../../i18n';

export type SendToTarget =
  | { nav: 'pdf-toolbox'; subTab: string }
  | { nav: 'doc-tools'; docTab: string }
  | { nav: 'convert' };

export interface SendToAction {
  id: string;
  labelKey: TranslationKey;
  target: SendToTarget;
  /** 目标工具需要左右两个输入时区分角色（如视觉对比「作为旧版/新版」） */
  role?: 'primary' | 'left' | 'right';
}

const PDF_ACTIONS: SendToAction[] = [
  { id: 'pdf.compress', labelKey: 'sendToCompress', target: { nav: 'pdf-toolbox', subTab: 'compress' } },
  { id: 'pdf.watermark', labelKey: 'sendToWatermark', target: { nav: 'pdf-toolbox', subTab: 'watermark' } },
  { id: 'pdf.organize', labelKey: 'sendToOrganizePages', target: { nav: 'pdf-toolbox', subTab: 'organize' } },
  { id: 'pdf.form', labelKey: 'sendToForm', target: { nav: 'pdf-toolbox', subTab: 'form' } },
  { id: 'pdf.visualDiffLeft', labelKey: 'sendToVisualDiffLeft', target: { nav: 'pdf-toolbox', subTab: 'visual-diff' }, role: 'left' },
  { id: 'pdf.visualDiffRight', labelKey: 'sendToVisualDiffRight', target: { nav: 'pdf-toolbox', subTab: 'visual-diff' }, role: 'right' },
  { id: 'pdf.booklet', labelKey: 'sendToBooklet', target: { nav: 'pdf-toolbox', subTab: 'booklet' } },
  { id: 'pdf.annotations', labelKey: 'sendToAnnotations', target: { nav: 'pdf-toolbox', subTab: 'annotations' } },
  { id: 'pdf.bates', labelKey: 'sendToBates', target: { nav: 'pdf-toolbox', subTab: 'bates' } },
  { id: 'docs.ocr', labelKey: 'sendToOcr', target: { nav: 'doc-tools', docTab: 'ocr' } },
  { id: 'docs.docsearch', labelKey: 'sendToDocSearch', target: { nav: 'doc-tools', docTab: 'docsearch' } },
  { id: 'docs.preflight', labelKey: 'docToolsTabPreflight', target: { nav: 'doc-tools', docTab: 'preflight' } },
  { id: 'pdf.analyzer', labelKey: 'pdfAnalyzerTab', target: { nav: 'pdf-toolbox', subTab: 'analyzer' } },
  { id: 'pdf.coverToc', labelKey: 'pdfCoverTocTab', target: { nav: 'pdf-toolbox', subTab: 'cover-toc' } },
  { id: 'pdf.seamStamp', labelKey: 'sendToSeamStamp', target: { nav: 'pdf-toolbox', subTab: 'seam-stamp' } },
  { id: 'pdf.sideBySideLeft', labelKey: 'sendToSideBySideLeft', target: { nav: 'pdf-toolbox', subTab: 'side-by-side' }, role: 'left' },
  { id: 'pdf.sideBySideRight', labelKey: 'sendToSideBySideRight', target: { nav: 'pdf-toolbox', subTab: 'side-by-side' }, role: 'right' },
  { id: 'docs.delivery', labelKey: 'docToolsTabDelivery', target: { nav: 'doc-tools', docTab: 'delivery' } }
];

const SPREADSHEET_ACTIONS: SendToAction[] = [
  { id: 'docs.tables', labelKey: 'sendToTableWorkbench', target: { nav: 'doc-tools', docTab: 'tables' } },
  { id: 'docs.mailmerge', labelKey: 'sendToMailMerge', target: { nav: 'doc-tools', docTab: 'mailmerge' } },
  { id: 'docs.tableprivacy', labelKey: 'docToolsTabTablePrivacy', target: { nav: 'doc-tools', docTab: 'tableprivacy' } },
  { id: 'docs.datasite', labelKey: 'sendToDataSite', target: { nav: 'doc-tools', docTab: 'datasite' } },
  { id: 'docs.preflight', labelKey: 'docToolsTabPreflight', target: { nav: 'doc-tools', docTab: 'preflight' } }
];

const IMAGE_ACTIONS: SendToAction[] = [
  { id: 'docs.imagebatch', labelKey: 'sendToImageBatch', target: { nav: 'doc-tools', docTab: 'imagebatch' } },
  { id: 'pdf.imagesToPdf', labelKey: 'sendToImagesToPdf', target: { nav: 'pdf-toolbox', subTab: 'images-to-pdf' } },
  { id: 'docs.ocr', labelKey: 'sendToOcr', target: { nav: 'doc-tools', docTab: 'ocr' } },
  { id: 'docs.contactsheet', labelKey: 'docToolsTabContactSheet', target: { nav: 'doc-tools', docTab: 'contactsheet' } },
  { id: 'docs.preflight', labelKey: 'docToolsTabPreflight', target: { nav: 'doc-tools', docTab: 'preflight' } }
];

const OFFICE_ACTIONS: SendToAction[] = [
  { id: 'docs.assets', labelKey: 'sendToAssetExtract', target: { nav: 'doc-tools', docTab: 'assets' } },
  { id: 'docs.stats', labelKey: 'sendToDocStats', target: { nav: 'doc-tools', docTab: 'stats' } },
  { id: 'docs.bookbuilder', labelKey: 'sendToBookBuilder', target: { nav: 'doc-tools', docTab: 'bookbuilder' } },
  { id: 'docs.diff', labelKey: 'sendToDocDiff', target: { nav: 'doc-tools', docTab: 'diff' } },
  { id: 'docs.delivery', labelKey: 'docToolsTabDelivery', target: { nav: 'doc-tools', docTab: 'delivery' } },
  { id: 'docs.preflight', labelKey: 'docToolsTabPreflight', target: { nav: 'doc-tools', docTab: 'preflight' } }
];

const TEXT_ACTIONS: SendToAction[] = [
  { id: 'convert', labelKey: 'sendToConvert', target: { nav: 'convert' } },
  { id: 'docs.diff', labelKey: 'sendToDocDiff', target: { nav: 'doc-tools', docTab: 'diff' } },
  { id: 'docs.split', labelKey: 'sendToDocSplit', target: { nav: 'doc-tools', docTab: 'split' } },
  { id: 'docs.stats', labelKey: 'sendToDocStats', target: { nav: 'doc-tools', docTab: 'stats' } },
  { id: 'docs.bookbuilder', labelKey: 'sendToBookBuilder', target: { nav: 'doc-tools', docTab: 'bookbuilder' } },
  { id: 'docs.textcleaner', labelKey: 'sendToTextCleaner', target: { nav: 'doc-tools', docTab: 'textcleaner' } },
  { id: 'docs.slides', labelKey: 'sendToMdSlides', target: { nav: 'doc-tools', docTab: 'slides' } },
  { id: 'docs.preflight', labelKey: 'docToolsTabPreflight', target: { nav: 'doc-tools', docTab: 'preflight' } }
];

const FALLBACK_ACTIONS: SendToAction[] = [
  { id: 'convert', labelKey: 'sendToConvert', target: { nav: 'convert' } }
];

/** 提取小写扩展名（含点），无扩展名或隐藏文件返回空字符串 */
export function getSendToExtension(filePath: string): string {
  if (!filePath || typeof filePath !== 'string') return '';
  const clean = filePath.trim().toLowerCase();
  const slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  const dot = clean.lastIndexOf('.');
  if (dot <= slash + 0 || dot === clean.length - 1) return '';
  // 文件名为 ".gitignore" 时不算扩展名
  const base = clean.slice(slash + 1);
  if (dot === slash + 1 && base.indexOf('.', 1) === -1) return '';
  return clean.slice(dot);
}

function cloneActions(actions: SendToAction[]): SendToAction[] {
  return actions.map(action => ({ ...action, target: { ...action.target } }));
}

/** 按扩展名返回「继续处理」可选动作（保持推荐顺序，返回副本避免调用方修改常量） */
export function getSendToActions(filePath: string): SendToAction[] {
  const ext = getSendToExtension(filePath);
  switch (ext) {
    case '.pdf':
      return cloneActions(PDF_ACTIONS);
    case '.xlsx':
    case '.xlsm':
    case '.csv':
    case '.tsv':
    case '.json':
    case '.yaml':
    case '.yml':
    case '.xml':
      return cloneActions(SPREADSHEET_ACTIONS);
    case '.png':
    case '.jpg':
    case '.jpeg':
    case '.webp':
    case '.bmp':
      return cloneActions(IMAGE_ACTIONS);
    case '.docx':
    case '.pptx':
    case '.epub':
      return cloneActions(OFFICE_ACTIONS);
    case '.md':
    case '.markdown':
    case '.html':
    case '.htm':
    case '.txt':
      return cloneActions(TEXT_ACTIONS);
    default:
      return cloneActions(FALLBACK_ACTIONS);
  }
}

export function hasSendToActions(filePath: string): boolean {
  return getSendToActions(filePath).length > 0;
}
