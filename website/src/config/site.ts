/**
 * 官网集中配置：GitHub 仓库信息、格式矩阵数据与简中/英文文案。
 * 若仓库地址变更，仅需修改 GITHUB_OWNER / GITHUB_REPO 两处。
 */
export const GITHUB_OWNER = 'ruY9527';
export const GITHUB_REPO = 'file-convert-desk';

// 自动从 .git/config 的 origin remote 解析，非占位符
export const IS_REPO_PLACEHOLDER =
  GITHUB_OWNER.startsWith('<') || GITHUB_REPO.startsWith('<');

export const GITHUB_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
export const RELEASES_URL = `${GITHUB_URL}/releases`;
export const ISSUES_URL = `${GITHUB_URL}/issues`;
export const RELEASES_LATEST_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const PAGES_URL = `https://${GITHUB_OWNER.toLowerCase()}.github.io/${GITHUB_REPO}/`;
export const OG_COVER_URL = `${PAGES_URL}og-cover.svg`;

export type Lang = 'zh' | 'en';
export type Theme = 'dark' | 'light';
export type Platform = 'macos' | 'windows' | 'linux' | 'unknown';
export type Bilingual = Record<Lang, string>;

export interface FormatInfo {
  id: string;
  label: string;
  ext: string;
  tone: 'indigo' | 'sky' | 'emerald' | 'neutral';
}

export const FORMATS: FormatInfo[] = [
  { id: 'pdf', label: 'PDF', ext: '.pdf', tone: 'indigo' },
  { id: 'docx', label: 'Word', ext: '.docx', tone: 'sky' },
  { id: 'md', label: 'Markdown', ext: '.md', tone: 'indigo' },
  { id: 'html', label: 'HTML', ext: '.html', tone: 'neutral' },
  { id: 'txt', label: 'TXT', ext: '.txt', tone: 'neutral' },
  { id: 'rtf', label: 'RTF', ext: '.rtf', tone: 'neutral' },
  { id: 'xlsx', label: 'Excel', ext: '.xlsx', tone: 'emerald' },
  { id: 'csv', label: 'CSV', ext: '.csv', tone: 'emerald' },
  { id: 'pptx', label: 'PPT', ext: '.pptx', tone: 'neutral' },
  { id: 'epub', label: 'EPUB', ext: '.epub', tone: 'sky' },
  { id: 'png', label: 'PNG', ext: '.png', tone: 'sky' },
  { id: 'jpg', label: 'JPG', ext: '.jpg', tone: 'sky' },
  { id: 'webp', label: 'WebP', ext: '.webp', tone: 'sky' },
  { id: 'svg', label: 'SVG', ext: '.svg', tone: 'sky' },
  { id: 'bmp', label: 'BMP', ext: '.bmp', tone: 'sky' },
  { id: 'eml', label: 'EML', ext: '.eml', tone: 'neutral' },
  { id: 'srt', label: 'SRT', ext: '.srt', tone: 'indigo' },
  { id: 'vtt', label: 'VTT', ext: '.vtt', tone: 'indigo' },
  { id: 'opml', label: 'OPML', ext: '.opml', tone: 'indigo' },
  { id: 'ics', label: 'ICS', ext: '.ics', tone: 'indigo' },
  { id: 'vcf', label: 'VCF', ext: '.vcf', tone: 'indigo' },
  { id: 'odt', label: 'ODT', ext: '.odt', tone: 'emerald' },
  { id: 'ods', label: 'ODS', ext: '.ods', tone: 'emerald' },
  { id: 'odp', label: 'ODP', ext: '.odp', tone: 'emerald' },
  { id: 'json', label: 'JSON', ext: '.json', tone: 'neutral' },
  { id: 'yaml', label: 'YAML', ext: '.yaml', tone: 'neutral' },
  { id: 'xml', label: 'XML', ext: '.xml', tone: 'neutral' },
  { id: 'tsv', label: 'TSV', ext: '.tsv', tone: 'emerald' },
];

export interface SourceCapability {
  id: string;
  targets: string[];
  note: Bilingual;
}

/** 与桌面端 src/converter/adapters.ts 能力注册表保持一致 */
export const SOURCE_CAPABILITIES: SourceCapability[] = [
  {
    id: 'pdf',
    targets: ['docx', 'md', 'html', 'txt', 'csv', 'xlsx', 'epub', 'png', 'jpg', 'webp'],
    note: {
      zh: '文本版面恢复；扫描件自动渲染为图片嵌入；支持密码与页码范围，可导出 PNG / JPG / WebP。',
      en: 'Layout-aware text recovery; scanned pages embedded as images; password & page-range support, plus PNG / JPG / WebP export.',
    },
  },
  {
    id: 'docx',
    targets: ['pdf', 'md', 'html', 'txt', 'csv', 'xlsx', 'epub'],
    note: {
      zh: '按需读取，保留标题、列表与表格结构，可提取内嵌表格为 Excel / CSV。',
      en: 'Reads on demand while preserving headings, lists and tables; embedded tables can be extracted to Excel / CSV.',
    },
  },
  {
    id: 'md',
    targets: ['pdf', 'docx', 'html', 'txt', 'csv', 'xlsx', 'epub'],
    note: {
      zh: 'markdown-it 解析，离线渲染 KaTeX 公式、代码高亮与 Mermaid 矢量图，支持表格提取。',
      en: 'markdown-it parsing with offline KaTeX, syntax highlighting and Mermaid SVG diagrams; table extraction supported.',
    },
  },
  {
    id: 'html',
    targets: ['pdf', 'docx', 'md', 'txt', 'csv', 'xlsx', 'epub'],
    note: {
      zh: 'turndown 转 Markdown，移除危险脚本与不安全协议，保留语义结构。',
      en: 'Converts via turndown with dangerous scripts and unsafe protocols stripped, keeping semantic structure.',
    },
  },
  {
    id: 'txt',
    targets: ['pdf', 'docx', 'md', 'html', 'csv', 'xlsx', 'epub'],
    note: {
      zh: 'chardet + iconv-lite 自动识别 GBK / GB18030 编码，智能恢复段落结构。',
      en: 'Automatic GBK / GB18030 detection with chardet + iconv-lite and smart paragraph recovery.',
    },
  },
  {
    id: 'rtf',
    targets: ['pdf', 'docx', 'md', 'html', 'txt', 'csv', 'xlsx', 'epub'],
    note: {
      zh: '自动规范化为 DOCX 中间格式后继续转换，适合旧版富文本文档。',
      en: 'Normalized to a DOCX intermediate before conversion — ideal for legacy rich-text documents.',
    },
  },
  {
    id: 'xlsx',
    targets: ['pdf', 'docx', 'md', 'html', 'txt', 'csv', 'json', 'yaml', 'xml', 'tsv'],
    note: {
      zh: '多 Sheet 分节导出，DOCX 生成原生表格；以首行作键反导 JSON / YAML / XML / TSV。',
      en: 'Multi-sheet sections and native DOCX tables; reverse-export to JSON / YAML / XML / TSV using the first row as keys.',
    },
  },
  {
    id: 'csv',
    targets: ['pdf', 'docx', 'md', 'html', 'txt', 'xlsx', 'json', 'yaml', 'xml', 'tsv'],
    note: {
      zh: '编码自动检测防 GBK 乱码，自动识别分隔符与表头，可反导 JSON / YAML。',
      en: 'Automatic encoding and delimiter detection; reverse-export to JSON / YAML and more.',
    },
  },
  {
    id: 'pptx',
    targets: ['pdf', 'docx', 'md', 'html', 'txt'],
    note: {
      zh: '按幻灯片顺序提取标题、正文、表格与演讲者备注。',
      en: 'Extracts titles, body text, tables and speaker notes in slide order.',
    },
  },
  {
    id: 'epub',
    targets: ['pdf', 'docx', 'md', 'html', 'txt'],
    note: {
      zh: '按 spine 顺序读取并清洗章节，内联相对图片资源。',
      en: 'Reads and cleans chapters in spine order with inline relative images.',
    },
  },
  {
    id: 'png',
    targets: ['jpg', 'webp', 'bmp', 'pdf'],
    note: {
      zh: '与 JPG / WebP / BMP 互转（可调质量、透明转白底），也可批量合成为单个 PDF。',
      en: 'Convert to/from JPG / WebP / BMP (quality & white background) or batch-combine into a single PDF.',
    },
  },
  {
    id: 'jpg',
    targets: ['png', 'webp', 'bmp', 'pdf'],
    note: {
      zh: '互转 PNG / WebP / BMP，可设置质量与最大宽度等比缩放，支持合成为 PDF。',
      en: 'Convert to PNG / WebP / BMP with configurable quality and max width, or combine into a PDF.',
    },
  },
  {
    id: 'webp',
    targets: ['png', 'jpg', 'bmp', 'pdf'],
    note: {
      zh: 'WebP 与 PNG / JPG / BMP 互转，或自动转码后嵌入 PDF。',
      en: 'Convert WebP to/from PNG / JPG / BMP, or transcode automatically when embedding into PDF.',
    },
  },
  {
    id: 'eml',
    targets: ['pdf', 'docx', 'md', 'html', 'txt', 'csv', 'xlsx', 'epub'],
    note: {
      zh: '离线解析邮件头、清洗正文与附件清单，正文复用既有转换链路，附件可按需安全导出。',
      en: 'Offline parsing of headers, cleaned body and attachment list; body reuses the conversion pipeline, attachments can be exported safely on demand.',
    },
  },
  {
    id: 'srt',
    targets: ['vtt', 'txt', 'md', 'docx', 'pdf', 'html'],
    note: {
      zh: 'SRT ↔ VTT 时间轴精确转换，支持整体偏移并钳位 >= 0；可去时间轴按句末标点合并为逐字稿。',
      en: 'Exact SRT ↔ VTT timing with clamped offset (>= 0); strip timestamps and merge cues into readable transcripts.',
    },
  },
  {
    id: 'vtt',
    targets: ['srt', 'txt', 'md', 'docx', 'pdf', 'html'],
    note: {
      zh: '解析 WEBVTT 头与内联样式标签，支持转换为 SRT 或导出 TXT / MD / DOCX / PDF 文稿。',
      en: 'Parses WEBVTT headers and inline tags; export to SRT or clean TXT / MD / DOCX / PDF transcripts.',
    },
  },
  {
    id: 'svg',
    targets: ['png', 'jpg', 'webp', 'bmp', 'pdf'],
    note: {
      zh: '渲染前严格清洗 <script>、事件属性与外链（防 XSS/SSRF），支持 1x~4x 缩放与白底，或矢量 PDF。',
      en: 'Strips scripts, event handlers and external links before rendering; 1x~4x raster or crisp vector PDF.',
    },
  },
  {
    id: 'bmp',
    targets: ['png', 'jpg', 'webp', 'pdf'],
    note: {
      zh: '纯 JS 24/32 位 BMP 编解码，与 PNG / JPG / WebP 互转，无需外部工具。',
      en: 'Pure-JS 24/32-bit BMP encode/decode; convert to/from PNG / JPG / WebP offline.',
    },
  },
  {
    id: 'opml',
    targets: ['md', 'html', 'pdf', 'docx', 'txt'],
    note: {
      zh: '递归解析大纲树，支持缩进列表或 H1-H6 标题双向互转，兼容 XMind / 幕布 / RSS 导入。',
      en: 'Recursive outline tree with bidirectional indented-list / H1-H6 heading conversion.',
    },
  },
  {
    id: 'ics',
    targets: ['csv', 'xlsx', 'html', 'pdf'],
    note: {
      zh: '离线解析 VEVENT 日程（折行与转义还原），导出标题、时间、地点与备注表格。',
      en: 'Offline VEVENT parsing with unfolded lines and escaping; export title, time, location and notes.',
    },
  },
  {
    id: 'vcf',
    targets: ['csv', 'xlsx', 'html', 'pdf'],
    note: {
      zh: '离线解析 vCard 通讯录，支持多号码与 QUOTED-PRINTABLE UTF-8 中文解码。',
      en: 'Offline vCard parsing with multi-phone support and QUOTED-PRINTABLE UTF-8 decoding.',
    },
  },
  {
    id: 'odt',
    targets: ['docx', 'pdf', 'md', 'html', 'txt'],
    note: {
      zh: '复用 jszip + 安全 XML 解析，提取标题/段落/列表/表格后走既有 HTML 输出链路。',
      en: 'Reuses jszip + safe XML parsing to extract headings, paragraphs, lists and tables.',
    },
  },
  {
    id: 'ods',
    targets: ['xlsx', 'csv', 'md', 'html', 'pdf', 'json', 'yaml', 'xml', 'tsv'],
    note: {
      zh: '多工作表离线读取，忽略行尾空重复列并限制单行最多 256 列防 number-columns-repeated OOM。',
      en: 'Multi-sheet offline reading with trailing empty repeat-column stripping and a 256-column safety cap.',
    },
  },
  {
    id: 'odp',
    targets: ['md', 'html', 'pdf', 'docx', 'txt'],
    note: {
      zh: '按 draw:page 顺序提取幻灯片文本与演讲者备注，复用演示文稿输出链路。',
      en: 'Extracts slide text and speaker notes in draw:page order using the presentation pipeline.',
    },
  },
  {
    id: 'json',
    targets: ['yaml', 'xml', 'tsv', 'csv', 'xlsx', 'md', 'html', 'pdf'],
    note: {
      zh: 'Pretty / 压缩互转；深度上限 8 层的 flattenObject 将嵌套对象数组展平为规范表格。',
      en: 'Pretty / compact conversion; depth-capped (8) flattenObject turns nested object arrays into clean tables.',
    },
  },
  {
    id: 'yaml',
    targets: ['json', 'xml', 'tsv', 'csv', 'xlsx', 'md', 'html', 'pdf'],
    note: {
      zh: '按需动态加载轻量 yaml 包，限制别名展开，互转 JSON / XML / 表格。',
      en: 'On-demand lightweight yaml loading with alias limits; convert to/from JSON / XML / tables.',
    },
  },
  {
    id: 'xml',
    targets: ['json', 'yaml', 'tsv', 'csv', 'xlsx', 'md', 'html', 'pdf'],
    note: {
      zh: '复用安全 XML 解析并禁用 DTD / 外部实体防 XXE，互转结构化数据与表格。',
      en: 'Safe XML parsing with DTD / external entities disabled (anti-XXE); convert to data and tables.',
    },
  },
  {
    id: 'tsv',
    targets: ['json', 'yaml', 'xml', 'csv', 'xlsx', 'md', 'html', 'pdf'],
    note: {
      zh: '显式制表符分隔解析，编码自动检测，以首行作键反导 JSON / YAML。',
      en: 'Explicit tab-delimited parsing with encoding detection and first-row-as-keys export to JSON / YAML.',
    },
  },
];

export interface MatrixFilter {
  id: string;
  label: Bilingual;
  sources: string[];
}

export const MATRIX_FILTERS: MatrixFilter[] = [
  { id: 'all', label: { zh: '全部', en: 'All' }, sources: [] },
  { id: 'pdf', label: { zh: 'PDF', en: 'PDF' }, sources: ['pdf'] },
  { id: 'word', label: { zh: 'Word / RTF', en: 'Word / RTF' }, sources: ['docx', 'rtf'] },
  { id: 'markdown', label: { zh: 'Markdown', en: 'Markdown' }, sources: ['md', 'html', 'txt'] },
  { id: 'sheet', label: { zh: '表格与数据', en: 'Sheets & Data' }, sources: ['xlsx', 'csv', 'tsv', 'json', 'yaml', 'xml'] },
  { id: 'pptx', label: { zh: 'PPTX', en: 'PPTX' }, sources: ['pptx'] },
  { id: 'epub', label: { zh: 'EPUB', en: 'EPUB' }, sources: ['epub'] },
  { id: 'image', label: { zh: '图片与矢量', en: 'Images & SVG' }, sources: ['png', 'jpg', 'webp', 'svg', 'bmp'] },
  { id: 'eml', label: { zh: '邮件', en: 'Email' }, sources: ['eml'] },
  { id: 'subtitle', label: { zh: '字幕', en: 'Subtitles' }, sources: ['srt', 'vtt'] },
  { id: 'outline', label: { zh: '大纲 / 日程 / 名片', en: 'Outline / PIM' }, sources: ['opml', 'ics', 'vcf'] },
  { id: 'odf', label: { zh: 'OpenDocument', en: 'OpenDocument' }, sources: ['odt', 'ods', 'odp'] },
];

const zh = {
  meta: {
    title: '文件转换助手 — 文档格式互转，本就该如此简单',
    description:
      '100% 离线运行、零外部依赖、28 种主流格式互转、专业 PDF 工具箱。你的文件永远只留在自己的电脑上。',
  },
  nav: {
    brand: '文件转换助手',
    features: '功能亮点',
    formats: '格式矩阵',
    pdf: 'PDF 工具箱',
    privacy: '隐私对比',
    download: '下载',
    themeToLight: '切换到浅色主题',
    themeToDark: '切换到深色主题',
    langSwitch: 'Switch to English',
    github: '访问 GitHub 仓库',
    cta: '免费下载',
    menu: '打开导航菜单',
  },
  hero: {
    badge: 'v5.2 · 完全离线 · MIT 开源',
    titleLead: '文档格式互转，',
    titleAccent: '本就该如此简单',
    subtitle:
      '支持 PDF、Office、ODF、字幕、图片、OPML/ICS/VCF 与 JSON/YAML/XML 等 28 种格式及离线 OCR。零外部依赖、双击即用，你的文件永远只留在自己的电脑上。',
    downloadByPlatform: {
      macos: '下载 macOS 版 (.dmg)',
      windows: '下载 Windows 版 (.exe)',
      linux: '下载 Linux 版 (.AppImage)',
      unknown: '免费下载桌面版',
    },
    viewAll: '查看全部版本',
    source: 'GitHub 源码',
    mockupCaption: '交互式预览 · 点击窗口内标签与主题即时切换',
  },
  trust: {
    items: [
      { value: '100%', label: '离线运行' },
      { value: '0', label: '外部依赖' },
      { value: '28', label: '主流格式' },
      { value: '独立进程', label: '批量不卡顿' },
      { value: 'MIT', label: '开源免费' },
    ],
  },
  bento: {
    eyebrow: 'FEATURES',
    title: '把专业的事，做得毫不费力',
    subtitle: '从格式互转到 PDF 深度编辑，一个离线桌面应用全部覆盖。',
    cards: {
      matrix: {
        tag: '全格式互转',
        title: '一个窗口，打通 28 种格式',
        desc: '基于动态能力表的转换引擎，自动过滤目标格式、逐文件配置、批量队列处理，PDF / DOCX / Markdown / 表格 / PPT / EPUB / 图片自由流转。',
        hint: 'PDF → DOCX → MD → EPUB 一键串联',
      },
      pdf: {
        tag: 'PDF 工具箱',
        title: '不只是转换，更能精修',
        desc: '26 项离线 PDF 工具：合并、书签拆分、缩略图整理、三档压缩、加密解密、骑缝章、封面与可点击目录、结构分析、双文档并排对照、表单填表与视觉比对。',
      },
      ocr: {
        tag: '离线 OCR',
        title: '扫描件也能变成可编辑文档',
        desc: '基于 Tesseract.js (WASM)，语言包按需缓存；断网即可将扫描 PDF 与图片识别为 Word / Markdown。',
      },
      markdown: {
        tag: '富媒体 Markdown',
        title: '公式、代码与流程图，离线一样漂亮',
        desc: '内嵌 KaTeX 数学公式、highlight.js 语法高亮与 Mermaid 矢量流程图，导出 HTML / PDF 断网无损。',
      },
      privacy: {
        tag: '签名 · 打码 · 脱敏',
        title: '处理敏感文件，多一层安心',
        desc: '手写签名与印章叠加、物理光栅化真打码（不可提取原文）、正则一键脱敏手机号与身份证号。',
      },
      workflow: {
        tag: '专业工作流',
        title: '为高频批量与合规交付而生',
        desc: 'Workflow Studio v2 多节点编排（转换→PDF精修→外发合规体检→自动隐私净化→交付封包 ZIP）、热文件夹、25 工具本地 MCP Server 与 fcd 命令行。',
        hint: '拖入文件夹 · 后台自动完成',
      },
    },
  },
  matrix: {
    eyebrow: 'FORMAT MATRIX',
    title: '清楚支持什么，也坦白边界在哪',
    subtitle: '点选任意源格式，查看它能导出哪些目标格式与真实能力说明。',
    filterLabel: '按类别筛选',
    sourceCol: '源格式',
    targetCol: '可导出目标',
    capability: '能力备注',
    selectHint: '点击左侧源格式查看详情',
    boundaryTitle: '真实边界说明',
    boundary:
      '旧版二进制 .doc 暂不支持，请先另存为 .docx；PPTX / Excel 转换仅提取文字、表格、备注与结构，不还原复杂动画、精确图形排版或公式计算。',
  },
  workflow: {
    eyebrow: 'HOW IT WORKS',
    title: '三步，交给它就好',
    subtitle: '没有账号、没有上传、没有排队，打开即用。',
    steps: [
      {
        num: '01',
        title: '拖入文件或整个文件夹',
        desc: '支持批量拖放与递归扫描，一次最多 500 个文件，自动过滤不支持的格式。',
      },
      {
        num: '02',
        title: '选择目标格式或预设',
        desc: '逐文件独立配置，或一键「全部转为」；常用参数可保存为预设反复调用。',
      },
      {
        num: '03',
        title: '一键转换 · 预览 · 签名',
        desc: '独立后台进程并行处理，完成后可单页预览、左右对比、水印签名或打包导出。',
      },
    ],
  },
  privacy: {
    eyebrow: 'PRIVACY FIRST',
    title: '你的文件，不必离开这台电脑',
    subtitle: '同样一次转换，把数据主权留在自己手里。',
    online: {
      badge: '传统在线转换网站',
      items: [
        '文件上传至第三方服务器',
        '限制文件大小、次数与并发',
        '排队等待、弹窗与广告干扰',
        '强制付费才能去掉水印',
        '断网即不可用',
      ],
    },
    local: {
      badge: '文件转换助手 · 纯本地',
      items: [
        '数据 100% 留在本机，零上传',
        '无大小与次数限制，批量随心',
        '零广告、零遥测、零账号',
        '完全免费开源（MIT）',
        '离线随时可用，双击即开',
      ],
    },
  },
  download: {
    eyebrow: 'DOWNLOAD',
    title: '现在就把文件主权拿回来',
    subtitle: '选择你的平台，下载即用；所有核心转换全程离线。',
    loading: '正在获取最新发行版…',
    latestBadge: '最新版本',
    released: '发布于',
    viewAllReleases: '查看全部发行版',
    fallbackTitle: '前往 GitHub Releases 下载',
    fallbackDesc: '暂时无法读取实时版本信息（可能遇到网络波动或 API 限流），请直接前往 Releases 页面选择适合你系统的安装包。',
    assetMac: 'macOS 安装包',
    assetWin: 'Windows 安装包',
    assetLinux: 'Linux 安装包',
    noAsset: '暂无匹配的安装包，请查看 Releases 页面',
    shaNote: 'SHA-256 校验说明',
    shaDesc: '每个发行版均附带 checksums 文件，下载后可核对哈希值确保安装包完整未被篡改。',
    platformNote: '平台支持：Windows 10/11 · macOS 12+（Apple Silicon & Intel）· Linux（AppImage / deb）',
    size: '大小',
  },
  footer: {
    tagline: '离线、克制、可靠的桌面文档转换工具。你的文件永远只属于你。',
    license: 'MIT License · 开源免费',
    columns: [
      {
        title: '产品',
        links: [
          { label: '下载安装', href: '#download' },
          { label: '更新日志', href: 'releases' },
          { label: '功能亮点', href: '#features' },
        ],
      },
      {
        title: '资源',
        links: [
          { label: '使用指南', href: 'readme' },
          { label: '格式矩阵', href: '#formats' },
          { label: '常见问题', href: 'issues' },
        ],
      },
      {
        title: '社区',
        links: [
          { label: 'GitHub', href: 'github' },
          { label: '提交 Issue', href: 'issues' },
          { label: '贡献代码', href: 'github' },
        ],
      },
    ],
  },
  mockup: {
    appName: '文件转换助手',
    tabs: { convert: '格式转换', pdf: 'PDF 工具箱' },
    theme: { dark: '深色', light: '浅色' },
    sidebarTitle: '工作区',
    sidebarConvert: '格式转换',
    sidebarPdf: 'PDF 工具箱',
    sidebarQueue: '转换队列',
    sidebarSettings: '转换设置',
    convertHeading: '添加文件开始转换',
    convertDrop: '拖拽文件或文件夹到此处，或点击选择',
    convertTarget: '目标格式',
    convertBtn: '开始转换',
    files: [
      { name: '季度报告.docx', meta: 'DOCX · 2.4 MB', target: 'PDF' },
      { name: '产品需求.md', meta: 'Markdown · 86 KB', target: 'DOCX' },
      { name: '数据汇总.xlsx', meta: 'Excel · 1.1 MB', target: 'CSV' },
    ],
    pdfHeading: 'PDF 工具箱',
    pdfTools: [
      { name: '合并 PDF', desc: '多份文档顺序合成' },
      { name: '拆分 / 提取', desc: '按页码或一级书签' },
      { name: '压缩瘦身', desc: '轻度 / 均衡 / 极限' },
      { name: '水印与加密', desc: '中文水印 · 密码保护' },
      { name: '页面整理', desc: '缩略图拖拽 / 旋转' },
      { name: 'PDF 转图片', desc: 'PNG / JPG · 高清导出' },
    ],
    statusOffline: '完全离线 · 0 网络请求',
    statusReady: '就绪',
  },
};

export type Copy = typeof zh;

const en: Copy = {
  meta: {
    title: 'File Convert Desk — Document conversion, made effortless',
    description:
      '100% offline, zero external dependencies, 28 formats, full PDF toolbox. Your files never leave your computer.',
  },
  nav: {
    brand: 'File Convert Desk',
    features: 'Features',
    formats: 'Formats',
    pdf: 'PDF Tools',
    privacy: 'Privacy',
    download: 'Download',
    themeToLight: 'Switch to light theme',
    themeToDark: 'Switch to dark theme',
    langSwitch: '切换为简体中文',
    github: 'Visit GitHub repository',
    cta: 'Download Free',
    menu: 'Toggle navigation menu',
  },
  hero: {
    badge: 'v5.2 · Fully Offline · MIT Open Source',
    titleLead: 'Document conversion, ',
    titleAccent: 'effortlessly simple',
    subtitle:
      'Convert 28 formats — PDF, Office, ODF, subtitles, images, OPML/ICS/VCF, JSON/YAML/XML — with offline OCR. Zero dependencies, double-click to launch.',
    downloadByPlatform: {
      macos: 'Download for macOS (.dmg)',
      windows: 'Download for Windows (.exe)',
      linux: 'Download for Linux (.AppImage)',
      unknown: 'Download Desktop App',
    },
    viewAll: 'All versions',
    source: 'GitHub Source',
    mockupCaption: 'Interactive preview · click tabs & theme inside the window',
  },
  trust: {
    items: [
      { value: '100%', label: 'Offline' },
      { value: '0', label: 'Dependencies' },
      { value: '28', label: 'Formats' },
      { value: 'Isolated', label: 'Smooth batches' },
      { value: 'MIT', label: 'Free & Open' },
    ],
  },
  bento: {
    eyebrow: 'FEATURES',
    title: 'Serious capability, zero friction',
    subtitle: 'From format conversion to deep PDF editing — one offline desktop app.',
    cards: {
      matrix: {
        tag: 'Universal Conversion',
        title: '28 formats, one clean window',
        desc: 'A capability-driven engine that filters valid targets automatically, with per-file settings, batch queues and free-flow between PDF, DOCX, Markdown, sheets, PPT, EPUB and images.',
        hint: 'PDF → DOCX → MD → EPUB in one flow',
      },
      pdf: {
        tag: 'PDF Toolbox',
        title: 'More than conversion — real editing',
        desc: '26 offline PDF tools: merge, bookmark split, thumbnail reorder, 3-level compression, encrypt/decrypt, seam stamps, cover & clickable TOC, structure analyzer, side-by-side comparison, forms and visual diff.',
      },
      ocr: {
        tag: 'Offline OCR',
        title: 'Scans become editable documents',
        desc: 'Powered by Tesseract.js (WASM) with on-demand cached language packs. Turn scanned PDFs and images into Word / Markdown with no internet.',
      },
      markdown: {
        tag: 'Rich Markdown',
        title: 'Math, code and diagrams, beautifully offline',
        desc: 'Embedded KaTeX math, highlight.js syntax coloring and Mermaid vector diagrams — export to HTML / PDF without a connection.',
      },
      privacy: {
        tag: 'Sign · Redact · Sanitize',
        title: 'Extra care for sensitive documents',
        desc: 'Handwritten signature & stamp overlays, true rasterized redaction (original text unrecoverable), and one-click regex sanitization for phone / ID numbers.',
      },
      workflow: {
        tag: 'Pro Workflows',
        title: 'Built for high-volume batches',
        desc: 'UtilityProcess isolation, naming templates, hot folders, conversion presets, fcd CLI, plus optional BYO-key or local Ollama AI formatting.',
        hint: 'Drop a folder · let it finish',
      },
    },
  },
  matrix: {
    eyebrow: 'FORMAT MATRIX',
    title: 'Clear about what works — and honest about limits',
    subtitle: 'Pick any source format to see its export targets and real capabilities.',
    filterLabel: 'Filter by category',
    sourceCol: 'Source',
    targetCol: 'Export targets',
    capability: 'Capability note',
    selectHint: 'Select a source format on the left',
    boundaryTitle: 'Honest boundaries',
    boundary:
      'Legacy binary .doc is not supported — save as .docx first. PPTX / Excel conversion extracts text, tables, notes and structure only; complex animations, exact graphic layouts and formula calculation are out of scope.',
  },
  workflow: {
    eyebrow: 'HOW IT WORKS',
    title: 'Three steps. That is all.',
    subtitle: 'No accounts, no uploads, no queues. Open and go.',
    steps: [
      {
        num: '01',
        title: 'Drop files or a whole folder',
        desc: 'Batch drag-and-drop with recursive folder scanning, up to 500 files at once, unsupported files filtered out.',
      },
      {
        num: '02',
        title: 'Choose a target format or preset',
        desc: 'Configure each file independently or use "Convert all to"; save recurring settings as presets.',
      },
      {
        num: '03',
        title: 'Convert · Preview · Sign',
        desc: 'Isolated background workers process in parallel; preview, split-compare, watermark or bundle when done.',
      },
    ],
  },
  privacy: {
    eyebrow: 'PRIVACY FIRST',
    title: 'Your files never need to leave this computer',
    subtitle: 'Same conversion, full control over your data.',
    online: {
      badge: 'Typical online converters',
      items: [
        'Files uploaded to third-party servers',
        'File size, quota and concurrency limits',
        'Queues, pop-ups and advertising',
        'Paywall just to remove watermarks',
        'Useless when offline',
      ],
    },
    local: {
      badge: 'File Convert Desk · 100% Local',
      items: [
        'Data stays on your machine — zero uploads',
        'No size or usage limits, batch freely',
        'No ads, no telemetry, no accounts',
        'Completely free and open source (MIT)',
        'Works offline, anytime, double-click',
      ],
    },
  },
  download: {
    eyebrow: 'DOWNLOAD',
    title: 'Take back ownership of your files',
    subtitle: 'Pick your platform and go. Every core conversion runs offline.',
    loading: 'Fetching the latest release…',
    latestBadge: 'Latest release',
    released: 'Released',
    viewAllReleases: 'View all releases',
    fallbackTitle: 'Download from GitHub Releases',
    fallbackDesc:
      'Live release data is temporarily unavailable (network hiccup or API rate limit). Head straight to the Releases page to pick the installer for your OS.',
    assetMac: 'macOS installer',
    assetWin: 'Windows installer',
    assetLinux: 'Linux installer',
    noAsset: 'No matching installer yet — see the Releases page',
    shaNote: 'SHA-256 verification',
    shaDesc:
      'Every release ships a checksums file so you can verify the installer integrity before opening it.',
    platformNote: 'Platforms: Windows 10/11 · macOS 12+ (Apple Silicon & Intel) · Linux (AppImage / deb)',
    size: 'Size',
  },
  footer: {
    tagline: 'An offline, focused, reliable desktop converter. Your files belong only to you.',
    license: 'MIT License · Free & Open Source',
    columns: [
      {
        title: 'Product',
        links: [
          { label: 'Download', href: '#download' },
          { label: 'Changelog', href: 'releases' },
          { label: 'Features', href: '#features' },
        ],
      },
      {
        title: 'Resources',
        links: [
          { label: 'User Guide', href: 'readme' },
          { label: 'Format Matrix', href: '#formats' },
          { label: 'FAQ', href: 'issues' },
        ],
      },
      {
        title: 'Community',
        links: [
          { label: 'GitHub', href: 'github' },
          { label: 'Report an Issue', href: 'issues' },
          { label: 'Contribute', href: 'github' },
        ],
      },
    ],
  },
  mockup: {
    appName: 'File Convert Desk',
    tabs: { convert: 'Convert', pdf: 'PDF Toolbox' },
    theme: { dark: 'Dark', light: 'Light' },
    sidebarTitle: 'Workspace',
    sidebarConvert: 'Convert',
    sidebarPdf: 'PDF Toolbox',
    sidebarQueue: 'Queue',
    sidebarSettings: 'Settings',
    convertHeading: 'Add files to start converting',
    convertDrop: 'Drop files or a folder here, or click to browse',
    convertTarget: 'Target format',
    convertBtn: 'Start conversion',
    files: [
      { name: 'quarterly-report.docx', meta: 'DOCX · 2.4 MB', target: 'PDF' },
      { name: 'product-spec.md', meta: 'Markdown · 86 KB', target: 'DOCX' },
      { name: 'metrics.xlsx', meta: 'Excel · 1.1 MB', target: 'CSV' },
    ],
    pdfHeading: 'PDF Toolbox',
    pdfTools: [
      { name: 'Merge PDF', desc: 'Combine in order' },
      { name: 'Split / Extract', desc: 'By pages or bookmark' },
      { name: 'Compress', desc: 'Light / Balanced / Max' },
      { name: 'Watermark & Encrypt', desc: 'CN text · Password' },
      { name: 'Organize Pages', desc: 'Drag / rotate thumbnails' },
      { name: 'PDF to Images', desc: 'PNG / JPG · Hi-res' },
    ],
    statusOffline: 'Fully offline · 0 requests',
    statusReady: 'Ready',
  },
};

export const COPY: Record<Lang, Copy> = { zh, en };

export function resolveFooterHref(href: string): string {
  switch (href) {
    case 'releases':
      return RELEASES_URL;
    case 'issues':
      return ISSUES_URL;
    case 'readme':
      return `${GITHUB_URL}#readme`;
    case 'github':
      return GITHUB_URL;
    default:
      return href;
  }
}
