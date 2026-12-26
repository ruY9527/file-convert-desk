/**
 * v3.3 阶段 1：全局命令面板注册表与模糊匹配（纯前端、零新依赖）。
 * 每条命令携带中文全称、英文词、常见同义词与拼音首字母 keywords，
 * 支持中文 / 英文 / 拼音首字母 / 别名模糊搜索。
 */
import type { ConversionPreset, HistoryEntry } from '../../types';
import type { PdfPipelineRecipe } from '../../main/pdf-pipeline';
import { formatShortcutDisplay, getEffectiveShortcuts } from '../utils/shortcuts';
import type { Translator } from '../../i18n';
import type { SubTab } from './pdf-tools/types';

export type CommandCategory = 'quick' | 'pdf' | 'docs' | 'queue' | 'settings' | 'recent';

export interface CommandItem {
  id: string;
  category: CommandCategory;
  label: string;
  description?: string;
  keywords: string[];
  shortcut?: string;
  action: () => void;
}

export type SettingsTabKey = 'general' | 'output' | 'presets-ai' | 'plugins' | 'diagnostics' | 'mcp';
export type DocToolsTabKey =
  | 'diff' | 'split' | 'stats' | 'ocr' | 'assets' | 'mailmerge' | 'docsearch'
  | 'tables' | 'imagebatch' | 'organize' | 'bookbuilder' | 'preflight'
  | 'delivery' | 'tableprivacy' | 'textcleaner' | 'datasite' | 'contactsheet' | 'slides';

export interface CommandRegistryDeps {
  t: Translator;
  resolvedTheme: 'light' | 'dark';
  customShortcuts?: Record<string, string>;
  queuePaused: boolean;
  historyEntries: HistoryEntry[];
  presets: ConversionPreset[];
  recipes: PdfPipelineRecipe[];
  onRunRecipe: (recipe: PdfPipelineRecipe) => void;
  onAddFiles: () => void;
  onAddFolder: () => void;
  onClipboardPaste: () => void;
  onOpenTaskCenter: () => void;
  onOpenRedact: () => void;
  onToggleTheme: () => void;
  onOpenHelp: () => void;
  onOpenDocs: () => void;
  onOpenWhatsNew: () => void;
  onToggleSidebar: () => void;
  onOpenAutomation: () => void;
  onPdfSubTab: (tab: SubTab) => void;
  onDocToolsTab: (tab: DocToolsTabKey) => void;
  onQueuePause: () => void;
  onQueueResume: () => void;
  onQueueCancelPending: () => void;
  onQueueClearFinished: () => void;
  onSettingsTab: (tab: SettingsTabKey) => void;
  onOpenRecentFile: (entry: HistoryEntry) => void;
  onApplyPreset: (preset: ConversionPreset) => void;
}

/** 字符串有序子序列匹配（用于拼音首字母与口语简写） */
function subsequenceScore(needle: string, haystack: string): number {
  if (!needle) return 0;
  let ni = 0;
  let streak = 0;
  let bestStreak = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) {
      ni++;
      streak++;
      if (streak > bestStreak) bestStreak = streak;
    } else {
      streak = 0;
    }
  }
  if (ni < needle.length) return -1;
  return 18 + bestStreak * 4 - Math.floor((haystack.length - needle.length) / 12);
}

/** 单词粒度打分：前缀 > 子串 > 有序子序列 */
export function matchToken(token: string, label: string, keywords: string[], description?: string): number {
  let best = -1;
  const consider = (score: number) => { if (score > best) best = score; };
  const lowerLabel = label.toLowerCase();
  const lowerDesc = (description || '').toLowerCase();
  if (lowerLabel.startsWith(token)) consider(100);
  else if (lowerLabel.includes(token)) consider(80);
  else consider(subsequenceScore(token, lowerLabel));
  for (const kw of keywords) {
    const lower = kw.toLowerCase();
    if (lower === token) consider(95);
    else if (lower.startsWith(token)) consider(72);
    else if (lower.includes(token)) consider(60);
    else consider(subsequenceScore(token, lower));
  }
  if (lowerDesc.includes(token)) consider(40);
  return best;
}

/**
 * 多词 AND 模糊匹配，返回分数（越高越相关，-1 表示不匹配）。
 * 支持空格分词，例如 "pdf 压缩" 或 "ys pdf"。
 */
export function fuzzyScore(query: string, item: Pick<CommandItem, 'label' | 'keywords' | 'description'>): number {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;
  let total = 0;
  for (const token of tokens) {
    const score = matchToken(token, item.label, item.keywords, item.description);
    if (score < 0) return -1;
    total += score;
  }
  return total;
}

/** 过滤并按相关度降序；同分时保留注册表原始顺序 */
export function filterCommands<T extends Pick<CommandItem, 'label' | 'keywords' | 'description'>>(
  items: T[],
  query: string
): T[] {
  const trimmed = query.trim();
  if (!trimmed) return items;
  return items
    .map((item, index) => ({ item, index, score: fuzzyScore(trimmed, item) }))
    .filter(entry => entry.score >= 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(entry => entry.item);
}

/** 生成完整命令注册表（含 14 个 PDF 子工具、4 个文档工具、队列、设置与动态项） */
export function buildCommandRegistry(deps: CommandRegistryDeps): CommandItem[] {
  const { t } = deps;
  const activeShortcuts = getEffectiveShortcuts(deps.customShortcuts);
  const items: CommandItem[] = [];
  const add = (item: CommandItem) => items.push(item);

  // 快捷操作
  add({
    id: 'quick.add-files', category: 'quick', label: t('addMore'), description: t('cmdAddFilesDesc'),
    keywords: ['tj', 'tianjia', 'add', 'open', 'file', '添加文件', '选择文件', '导入'], shortcut: formatShortcutDisplay(activeShortcuts.addFiles),
    action: deps.onAddFiles
  });
  add({
    id: 'quick.add-folder', category: 'quick', label: t('addFolder'), description: t('cmdAddFolderDesc'),
    keywords: ['wj', 'wenjianjia', 'folder', 'dir', 'batch', '批量导入', '文件夹'],
    action: deps.onAddFolder
  });
  add({
    id: 'quick.clipboard-paste', category: 'quick', label: t('clipboardPaste'), description: t('cmdClipboardPasteDesc'),
    keywords: ['jt', 'jian tie', 'clipboard', 'paste', '截图', '粘贴', '即贴即转'], shortcut: formatShortcutDisplay(activeShortcuts.pasteClipboard),
    action: deps.onClipboardPaste
  });
  add({
    id: 'quick.task-center', category: 'quick', label: t('taskCenterTitle'), description: t('cmdTaskCenterDesc'),
    keywords: ['rw', 'renwu', 'queue', 'jobs', 'task', '任务', '队列', '进度'],
    action: deps.onOpenTaskCenter
  });
  add({
    id: 'quick.redact', category: 'quick', label: t('redactTitle'), description: t('cmdRedactDesc'),
    keywords: ['ys', 'yinsi', 'privacy', 'redact', 'mask', '脱敏', '打码', '隐私'],
    action: deps.onOpenRedact
  });
  add({
    id: 'quick.toggle-theme', category: 'quick',
    label: deps.resolvedTheme === 'dark' ? t('cmdThemeLight') : t('cmdThemeDark'),
    description: t('cmdThemeDesc'),
    keywords: ['zt', 'zhuti', 'theme', 'dark', 'light', '深色', '浅色', '主题', '夜间'],
    action: deps.onToggleTheme
  });
  add({
    id: 'quick.toggle-sidebar', category: 'quick', label: t('cmdToggleSidebar'), description: t('cmdToggleSidebarDesc'),
    keywords: ['cd', 'cedaolan', 'sidebar', 'collapse', '折叠', '侧栏'],
    action: deps.onToggleSidebar
  });
  add({
    id: 'quick.open-help', category: 'quick', label: t('cmdOpenHelp'), keywords: ['bz', 'bangzhu', 'help', 'shortcut', '帮助', '快捷键'],
    action: deps.onOpenHelp
  });
  add({
    id: 'quick.open-docs', category: 'quick', label: t('docsTitle'), keywords: ['sc', 'shouce', 'docs', 'manual', 'offline', '手册', '文档'],
    action: deps.onOpenDocs
  });
  add({
    id: 'quick.whats-new', category: 'quick', label: t('cmdWhatsNew'), keywords: ['gx', 'gengxin', 'whatsnew', 'release', '更新', '新功能'],
    action: deps.onOpenWhatsNew
  });
  add({
    id: 'quick.projects', category: 'quick', label: t('cmdProjects'), description: t('cmdProjectsDesc'),
    keywords: ['xm', 'xiangmu', 'project', 'automation', 'build', 'watch', '项目', '一键构建', '自动化'],
    action: deps.onOpenAutomation
  });

  // PDF 工具箱全部 14 个子工具（直达并自动切子标签）
  const pdfTools: { tab: SubTab; labelKey: Parameters<Translator>[0]; keywords: string[]; description?: string }[] = [
    { tab: 'merge', labelKey: 'pdfMergeTab', keywords: ['hb', 'hebing', 'merge', 'combine', 'join', '合并', '拼接'] },
    { tab: 'split', labelKey: 'pdfSplitTab', keywords: ['cf', 'chaifen', 'split', 'extract', 'range', '拆分', '提取', '页码'] },
    { tab: 'outline', labelKey: 'pdfOutlineTab', keywords: ['sycf', 'shuqian', 'outline', 'bookmark', '书签', '目录'] },
    { tab: 'bookmarks', labelKey: 'pdfBookmarksTab', keywords: ['sqbj', 'shuqian', 'bookmarks', 'toc', 'outline', '书签编辑', '目录编辑', 'markdown'] },
    { tab: 'normalize', labelKey: 'pdfNormalizeTab', keywords: ['cc', 'chicun', 'normalize', 'resize', 'crop', 'a4', '尺寸', '统一', '裁边', '裁切'] },
    { tab: 'organize', labelKey: 'pdfOrganizerTab', keywords: ['ymzl', 'zhengli', 'organize', 'reorder', 'rotate', 'delete', '页面整理', '排序', '旋转'] },
    { tab: 'images-to-pdf', labelKey: 'pdfImagesToPdfTab', keywords: ['tpzpdf', 'tupian', 'images', 'jpg', 'png', '图片转', '合成'] },
    { tab: 'nup', labelKey: 'pdfNUpTitle', keywords: ['np', 'nup', 'pinban', 'imposition', '拼版', '多页'] },
    { tab: 'booklet', labelKey: 'pdfBookletTab', keywords: ['dkqf', 'duikai', 'spread', 'booklet', 'xiaoc', 'impose', 'saddle', '对开', '切分', '小册子', '骑马钉', '拼版'] },
    { tab: 'sheet-composer', labelKey: 'pdfSheetComposerTab', keywords: ['zj', 'fp', 'idcard', 'receipt', 'invoice', 'a4', '身份证', '证件', '发票', '票据', '拼版'] },
    { tab: 'annotations', labelKey: 'pdfAnnotationsTab', keywords: ['pz', 'pizhu', 'annotation', 'highlight', 'link', 'note', '批注', '高亮', '超链接', '笔记'] },
    { tab: 'bates', labelKey: 'pdfBatesTab', keywords: ['bc', 'bates', 'numbering', 'legal', '贝茨', '连续编号', '卷宗'] },
    { tab: 'seam-stamp', labelKey: 'pdfSeamStampTab', keywords: ['qfz', 'qifengzhang', 'seam', 'stamp', 'seal', '骑缝章', '印章', '合同', '标书'] },
    { tab: 'cover-toc', labelKey: 'pdfCoverTocTab', keywords: ['fm', 'ml', 'cover', 'toc', 'index', '封面', '目录', '跳转'] },
    { tab: 'analyzer', labelKey: 'pdfAnalyzerTab', keywords: ['fx', 'fenxi', 'analyze', 'inspect', 'size', '结构分析', '体检', '分析'] },
    { tab: 'side-by-side', labelKey: 'pdfSideBySideTab', keywords: ['bp', 'bingpai', 'side', 'compare', '并排', '对照', '双栏'] },
    { tab: 'images', labelKey: 'pdfToImagesTab', keywords: ['pdfztp', 'daochu', 'toimages', 'png', 'jpg', '转图片', '导出'] },
    { tab: 'compress', labelKey: 'pdfCompressTab', keywords: ['ys', 'yasuoshou', 'compress', 'shrink', 'optimize', '压缩', '瘦身', '减小'] },
    { tab: 'form', labelKey: 'pdfFormTab', keywords: ['bd', 'biaodan', 'form', 'acroform', 'flatten', '表单', '填写', '展平', '汇总'] },
    { tab: 'visual-diff', labelKey: 'pdfVisualDiffTab', keywords: ['sjdb', 'visual', 'diff', 'pixel', '视觉对比', '像素对比', '红蓝对比'] },
    { tab: 'annotate', labelKey: 'pdfAnnotateTitle', keywords: ['qm', 'dama', 'annotate', 'sign', 'signature', 'redact', '签名', '打码', '标注'] },
    { tab: 'watermark', labelKey: 'pdfWatermarkTab', keywords: ['sy', 'shuiyin', 'watermark', 'stamp', '水印'] },
    { tab: 'page-numbers', labelKey: 'pdfPageNumbersTitle', keywords: ['ym', 'yehma', 'page-number', 'numbering', '页码', '编号'] },
    { tab: 'security', labelKey: 'pdfSecurityTab', keywords: ['jym', 'jiemi', 'encrypt', 'decrypt', 'password', '加密', '解密', '密码'] },
    { tab: 'metadata', labelKey: 'pdfMetadataTab', keywords: ['ysj', 'yuanshuju', 'metadata', 'info', 'clean', '元数据', '元信息', '隐私清空'] },
    { tab: 'pipeline', labelKey: 'pdfPipelineTab', keywords: ['cl', 'liushuixian', 'pipeline', 'batch', '串联', '流水线'] }
  ];
  for (const tool of pdfTools) {
    add({
      id: `pdf.${tool.tab}`, category: 'pdf',
      label: t(tool.labelKey),
      description: t('cmdPdfToolDesc', { name: t('tabPdfToolbox') }),
      keywords: ['pdf', ...tool.keywords],
      action: () => deps.onPdfSubTab(tool.tab)
    });
  }

  // 文档工具
  const docTools: { tab: DocToolsTabKey; labelKey: Parameters<Translator>[0]; keywords: string[] }[] = [
    { tab: 'diff', labelKey: 'docToolsTabDiff', keywords: ['db', 'duibi', 'diff', 'compare', '对比', '差异', '比较'] },
    { tab: 'split', labelKey: 'docToolsTabSplit', keywords: ['ch', 'chaifen', 'split', 'merge', '拆合', '拆分', '合并'] },
    { tab: 'stats', labelKey: 'docToolsTabStats', keywords: ['zstj', 'zishu', 'stats', 'count', 'words', '字数', '统计'] },
    { tab: 'assets', labelKey: 'assetExtractTitle', keywords: ['assets', 'tupian', 'tiqu', 'extract', 'images', '图片', '提取', '内嵌'] },
    { tab: 'mailmerge', labelKey: 'docToolsTabMailMerge', keywords: ['mm', 'mailmerge', 'merge', 'template', 'batch', '邮件合并', '模板', '批量生成'] },
    { tab: 'tables', labelKey: 'docToolsTabTables', keywords: ['bg', 'biaoge', 'table', 'excel', 'csv', 'merge', 'split', 'clean', '表格', '合并', '拆分', '去重'] },
    { tab: 'docsearch', labelKey: 'docToolsTabDocSearch', keywords: ['sou', 'sousuo', 'search', 'find', 'grep', 'regex', '全文检索', '检索', '搜索', '替换'] },
    { tab: 'ocr', labelKey: 'ocrProofreadTab', keywords: ['ocr', 'jiao', 'proofread', '校对', '识别'] },
    { tab: 'imagebatch', labelKey: 'docToolsTabImageBatch', keywords: ['tp', 'tupian', 'image', 'batch', 'exif', 'resize', 'watermark', '图片批处理', '去exif', '缩放', '压缩'] },
    { tab: 'organize', labelKey: 'docToolsTabOrganize', keywords: ['zl', 'zhengli', 'organize', 'dedupe', 'duplicate', 'sha256', 'rename', '重命名', '查重', '去重', '重复', '文件整理'] },
    { tab: 'bookbuilder', labelKey: 'docToolsTabBookBuilder', keywords: ['dzs', 'book', 'epub', 'chapter', 'toc', '电子书', '合集', '出版', '目录'] },
    { tab: 'preflight', labelKey: 'docToolsTabPreflight', keywords: ['hg', 'tj', 'preflight', 'audit', 'compliance', 'exif', 'sensitive', '合规', '体检', '外发', '审计'] },
    { tab: 'delivery', labelKey: 'docToolsTabDelivery', keywords: ['jf', 'fb', 'delivery', 'package', 'zip', 'office', 'metadata', '交付', '封包', '净化', '元数据'] },
    { tab: 'tableprivacy', labelKey: 'docToolsTabTablePrivacy', keywords: ['tm', 'tuomin', 'privacy', 'mask', 'anonymize', 'profile', '表格脱敏', '匿名化', '画像'] },
    { tab: 'textcleaner', labelKey: 'docToolsTabTextCleaner', keywords: ['qx', 'qingxi', 'text', 'clean', 'ocr', 'dedupe', '文本清洗', '去重', '合并断行'] },
    { tab: 'datasite', labelKey: 'docToolsTabDataSite', keywords: ['sj', 'zsk', 'schema', 'datadiff', 'site', 'tree', '数据对比', '知识库', '目录树', '校验'] },
    { tab: 'contactsheet', labelKey: 'docToolsTabContactSheet', keywords: ['lxb', 'contact', 'sheet', 'grid', 'gallery', '联系表', '拼图', '网格'] },
    { tab: 'slides', labelKey: 'docToolsTabSlides', keywords: ['hdp', 'ppt', 'slides', 'deck', 'presentation', 'markdown', '幻灯片', '演示'] }
  ];
  for (const tool of docTools) {
    add({
      id: `docs.${tool.tab}`, category: 'docs',
      label: t(tool.labelKey), description: t('navDocTools'),
      keywords: ['doc', 'document', ...tool.keywords],
      action: () => deps.onDocToolsTab(tool.tab)
    });
  }

  // 队列控制
  add({
    id: 'queue.pause', category: 'queue', label: t('taskCenterPause'), description: t('cmdQueueDesc'),
    keywords: ['zt', 'zanting', 'pause', 'queue', '暂停'],
    action: deps.onQueuePause
  });
  add({
    id: 'queue.resume', category: 'queue', label: t('taskCenterResume'), description: t('cmdQueueDesc'),
    keywords: ['hf', 'huifu', 'resume', 'continue', 'queue', '恢复', '继续'],
    action: deps.onQueueResume
  });
  add({
    id: 'queue.cancel-pending', category: 'queue', label: t('taskCenterCancelPending'), description: t('cmdQueueDesc'),
    keywords: ['qx', 'quxiao', 'cancel', 'pending', '取消等待'],
    action: deps.onQueueCancelPending
  });
  add({
    id: 'queue.clear-finished', category: 'queue', label: t('taskCenterClearFinished'), description: t('cmdQueueDesc'),
    keywords: ['ql', 'qingli', 'clear', 'finished', '清理', '清除'],
    action: deps.onQueueClearFinished
  });

  // 设置分区
  const settingsTabs: { tab: SettingsTabKey; labelKey: Parameters<Translator>[0]; keywords: string[] }[] = [
    { tab: 'general', labelKey: 'settingsTabGeneral', keywords: ['ty', 'tongyong', 'general', 'theme', 'locale', '通用', '外观', '语言'] },
    { tab: 'output', labelKey: 'settingsTabOutput', keywords: ['sc', 'shuchu', 'output', 'dir', 'save', '输出', '保存目录'] },
    { tab: 'presets-ai', labelKey: 'settingsTabPresetsAi', keywords: ['yz', 'yushe', 'preset', 'ai', '预设', '模型'] },
    { tab: 'plugins', labelKey: 'pluginTitle', keywords: ['cj', 'chajian', 'plugin', 'extension', '插件'] },
    { tab: 'mcp', labelKey: 'mcpTitle', keywords: ['mcp', 'server', 'ai', 'agent', '本地服务', '白名单'] },
    { tab: 'diagnostics', labelKey: 'settingsTabDiagnostics', keywords: ['zd', 'zhenduan', 'diagnostics', 'backup', 'log', '诊断', '备份', '日志'] }
  ];
  for (const tab of settingsTabs) {
    add({
      id: `settings.${tab.tab}`, category: 'settings', label: t(tab.labelKey), description: t('navSettings'),
      keywords: ['settings', 'shezhi', 'sz', ...tab.keywords],
      action: () => deps.onSettingsTab(tab.tab)
    });
  }

  // 动态项：最近转换文件（最多 5 个）
  for (const entry of deps.historyEntries.filter(e => e.outputPath).slice(0, 5)) {
    add({
      id: `recent.file.${entry.id}`, category: 'recent',
      label: entry.sourceName,
      description: t('cmdRecentFileDesc', { format: entry.targetFormat.toUpperCase() }),
      keywords: ['recent', 'zuijin', 'zj', 'history', '最近', '历史', entry.sourceName, entry.targetFormat],
      action: () => deps.onOpenRecentFile(entry)
    });
  }

  // 动态项：用户自定义预设
  for (const preset of deps.presets.filter(p => !p.builtin).slice(0, 12)) {
    add({
      id: `recent.preset.${preset.id}`, category: 'recent', label: preset.name,
      description: t('cmdPresetDesc', { format: preset.targetFormat.toUpperCase() }),
      keywords: ['preset', 'yushe', 'ys', ...preset.name.split(/\s+/)],
      action: () => deps.onApplyPreset(preset)
    });
  }

  // v3.4 阶段 2：动态项——已保存的 PDF 流水线 Recipe
  for (const recipe of deps.recipes.slice(0, 10)) {
    add({
      id: `recipe.${recipe.id}`, category: 'pdf', label: recipe.name,
      description: t('cmdRecipeDesc'),
      keywords: ['recipe', 'pdf', 'pipeline', 'liushuixian', 'cl', '流水线', '配方', ...recipe.name.split(/\s+/)],
      action: () => deps.onRunRecipe(recipe)
    });
  }

  return items;
}

export const CATEGORY_ORDER: CommandCategory[] = ['quick', 'pdf', 'docs', 'queue', 'settings', 'recent'];
