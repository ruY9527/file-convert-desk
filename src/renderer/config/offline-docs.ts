/**
 * v3.0 阶段 4：内置离线使用手册结构化静态章节（100% 离线，无网络请求）。
 * 覆盖格式矩阵、转换技巧、OCR 语言包离线导入、CLI 示例、快捷键、隐私安全与插件指引。
 */

export interface DocSection {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
  code?: string;
}

export const OFFLINE_DOC_SECTIONS: DocSection[] = [
  {
    id: 'formats',
    title: '支持格式矩阵',
    paragraphs: [
      '所有转换均在本机完成，核心引擎为离线内嵌的纯 JS 依赖，无需联网或安装 Office / Poppler 等外部工具。'
    ],
    bullets: [
      '输入（28 种）：PDF、DOCX、Markdown、HTML、TXT、RTF、CSV、TSV、XLSX、PPTX、EPUB、EML、图片（PNG/JPG/WebP/SVG/BMP）、字幕（SRT/VTT）、OPML、ICS、VCF、OpenDocument（ODT/ODS/ODP）与结构化数据（JSON/YAML/XML）。',
      '目标：PDF、DOCX、Markdown、HTML、TXT、CSV、TSV、XLSX、EPUB、PNG/JPG/WebP/BMP、SRT/VTT、OPML、JSON/YAML/XML（具体以所选源格式的能力表为准）。',
      '新增能力：SVG 渲染前清洗脚本与外链；ODS 单行最多 256 列防重复列 OOM；XML 解析禁用 DTD/外部实体；JSON 展平深度上限 8 层。',
      '旧版二进制 .doc/.xls/.ppt 与音视频、CAD/PSD、DRM 电子书不在支持范围内，请先另存为受支持的格式。',
      '可在首页直接拖入文件、文件夹或 ZIP；也可使用「网页 URL 归档」把公开网页离线保存。'
    ]
  },
  {
    id: 'quickstart',
    title: '快速开始与转换技巧',
    paragraphs: [
      '拖入文件后选择目标格式与预设，点击「开始转换」。多文件时可在队列里逐个调整目标格式或批量设置。'
    ],
    bullets: [
      '预设：内置学术打印 PDF、博客 Markdown、归档纯文本、扫描件 OCR 转 Word 等，也可将当前设置另存为自定义预设。',
      '冲突策略：同名输出默认自动追加序号，也可改为 _converted 后缀或覆盖确认。',
      '输出位置：与原文件同目录、下载文件夹、桌面或自定义目录；批量可保留相对目录层级。',
      '项目构建：在「自动化 → 项目构建」把一组源文件、输出目录与预设保存为项目，一键增量复跑，未变动文件自动跳过。'
    ]
  },
  {
    id: 'batch-search',
    title: '模板批量生成、全文检索与 PDF 排版精修（v3.5）',
    paragraphs: [
      'v3.5 新增能力全部离线运行：模板批量生成、跨格式全文检索与安全替换、PDF 书签编辑与页面尺寸统一。'
    ],
    bullets: [
      '模板批量生成（Mail Merge）：在「文档工具 → 模板批量生成」选择 DOCX / MD / HTML 模板与 XLSX / CSV / JSON 数据表，仅支持 {{字段}} 与 {{字段 | default:"默认值"}} 纯变量替换，绝不执行表达式或脚本；DOCX 跨 run 占位符会保留原样式；支持实时行预览、缺失字段提示、文件名模板清洗防路径穿越与可选 ZIP 打包。',
      '跨格式全文检索：在「文档工具 → 全文检索」扫描文件夹内 PDF / DOCX / XLSX / PPTX / EPUB / MD / HTML / TXT / CSV / JSON / YAML，命中定位到页码/单元格/段落/行号并可导出 CSV / Markdown；正则模式限制 256 字符并拦截嵌套量词（如 (a+)+）。',
      '安全批量替换：先执行 Dry-Run 查看命中数与行级 Diff；写入时强制输出到独立副本目录（保留相对目录结构），副本目录不得与源目录相同或嵌套，源文件绝不被修改。',
      'PDF 书签与页面精修：合并 PDF 可勾选自动生成一级书签；「PDF 工具箱 → 书签编辑」支持 1~3 级增删改与 Markdown 目录互导（UTF-16BE BOM 中文零乱码）；「PDF 工具箱 → 页面尺寸」支持 A4 / Letter / A3 / B5 等比居中缩放、宽页横放与 mm/% 四边裁切，并可加入 PDF Recipe 流水线。',
      'CLI 与 MCP：fcd 新增 mail-merge、search、pdf normalize 与 pdf merge --auto-bookmarks；本地 MCP Server 扩展至 12 个原子工具（新增 search_documents / mail_merge），所有路径仍严格校验白名单且默认关闭。'
    ]
  },
  {
    id: 'v37-workflow',
    title: '对开切分、查重整理与工作流接力（v3.7）',
    paragraphs: [
      'v3.7 新增 PDF 双页对开切分与小册子拼版、SHA-256 查重与安全批量重命名、跨工具「继续处理 ▾」接力、全量配置备份 v3 与插件健康诊断，全部离线运行。'
    ],
    bullets: [
      'PDF 对开切分与小册子：「PDF 工具箱 → 对开切分 / 小册子」支持横向或纵向对开、中缝比例 0.35~0.65、跳过封面 / 尾页与 LTR / RTL 阅读顺序，自动归一化旋转页；骑马钉小册子补齐至 4 的倍数页，支持 A4 / Letter 横向与左 / 右装订页序。',
      'SHA-256 查重存证：「文档工具 → 文件整理 → 重复文件」先按文件大小分桶再流式计算 SHA-256，结果按组展示并可导出 sha256sum 兼容清单与 CSV；默认不自动勾选任何文件，删除仅由用户显式勾选后移入系统回收站。',
      '安全批量重命名：「文件整理 → 批量重命名」支持查找替换（含正则防 ReDoS 守卫）、前缀 / 后缀、大小写与 {index} / {date} 占位符；执行前先 Dry-Run 冲突检测，执行时以两阶段临时名中转防止 A↔B 覆盖，并支持一键撤销最近一次重命名。',
      '继续处理接力：转换结果、工具输出栏、历史记录与任务中心的「继续处理 ▾」会按扩展名推荐后续工具，点击后自动跳转并预填当前文件（视觉对比自动区分左 / 右侧）。',
      '全量备份 v3 与插件健康：配置备份新增 projects.json 与 plugin-configs.json，仍强制剥离全部密钥字段并兼容旧版 v2 备份包；设置页插件卡片显示调用次数、失败数、平均耗时与最近错误角标。',
      '本地回环 API（v3.7）：仍默认关闭、仅绑定 127.0.0.1 且校验 Bearer Token；新增 GET /api/v1/presets、POST /api/v1/projects/:id/run、POST /api/v1/pdf/merge，并启用 60 次 / 分钟滑动窗口限流（超限返回 HTTP 429，/api/v1/health 豁免不计入）。'
    ]
  },
  {
    id: 'ocr',
    title: 'OCR 离线语言包导入',
    paragraphs: [
      'OCR 识别完全离线运行，软件绝不联网下载语言包。请自行准备 .traineddata 文件后手动导入。'
    ],
    bullets: [
      '在「文档工具 → OCR」中点击「导入语言包」，选择本地 chi_sim.traineddata、eng.traineddata 等文件。',
      '识别后可查看逐行置信度；低于阈值（默认 70）的文字会高亮，支持「下一处低置信度」跳转校对。',
      '扫描件 PDF OCR（v3.4）：支持页码范围（如 1-5, 8，单次上限 200 页）、1.5x/2x 渲染倍率、逐页进度与中途取消，可导出可检索双层 PDF / MD / DOCX / TXT。',
      '双层 PDF 通过不可见文本层（3 Tr + ToUnicode CMap）保留原图观感并支持全文搜索；使用标准 CID 中文字体（STSong-Light），建议同时导出 MD/DOCX 校对。',
      '多图批量 OCR（v3.4）：一次选择多张图片复用单个 Worker 识别，可逐图输出或合并为单个文档，中途取消保留已完成输出。',
      '语言包仅保存在本机用户数据目录，删除后即不再可用。'
    ]
  },
  {
    id: 'cli',
    title: '命令行（CLI）示例',
    paragraphs: [
      '应用内附带零外部框架依赖的命令行入口，适合批量脚本与定时任务调用。'
    ],
    code: [
      '# 将单个 Markdown 转为 PDF',
      'fcd convert input.md --to pdf --out ./output',
      '',
      '# 批量转换文件夹并指定预设',
      'fcd convert ./docs --to docx --preset academic-pdf --out ./output',
      '',
      '# 查看动态能力矩阵 / 字数统计 / 文档差异',
      'fcd formats --json',
      'fcd stats ./docs/report.pdf',
      'fcd diff ./old.md ./new.md',
      '',
      '# 项目增量构建与 PDF 高频工具',
      'fcd project list',
      'fcd project run my-project --force',
      'fcd pdf merge ./a.pdf ./b.pdf -o ./merged.pdf',
      '',
      '# v3.5：模板批量生成 / 跨格式全文检索 / PDF 精修',
      'fcd mail-merge letter.docx --data data.xlsx -t pdf -o ./out --name-template "{{部门}}-{{姓名}}" --zip',
      'fcd search ./docs --query "关键词" --ext pdf,docx --json',
      'fcd pdf merge ./a.pdf ./b.pdf -o ./merged.pdf --auto-bookmarks',
      'fcd pdf normalize ./in.pdf -o ./out.pdf --size A4 --crop 10,10,10,10',
      '',
      '# 查看版本与启动本地 MCP Server',
      'fcd --version',
      'fcd mcp'
    ].join('\n')
  },
  {
    id: 'shortcuts',
    title: '快捷键',
    paragraphs: ['桌面端支持以下快捷键提升效率（macOS 使用 ⌘，Windows/Linux 使用 Ctrl）。'],
    bullets: [
      'Ctrl / ⌘ + 1 ~ 6：切换主导航（转换 / PDF 工具箱 / 文档工具 / 历史 / 自动化 / 设置）',
      'Ctrl / ⌘ + K：打开全局命令面板（可直接搜索 PDF Recipe、最近文件与各功能入口）',
      'Ctrl / ⌘ + V：粘贴剪贴板截图或文本并自动嗅探格式进入转换队列（焦点不在输入框时生效）',
      'Ctrl / ⌘ + ,：打开设置',
      'Ctrl / ⌘ + B：折叠/展开侧边栏',
      'Ctrl / ⌘ + O：添加文件',
      'Ctrl / ⌘ + Enter：开始转换',
      'Esc：关闭当前弹窗'
    ]
  },
  {
    id: 'privacy',
    title: '隐私与安全',
    paragraphs: [
      '默认 100% 离线运行，零外部系统工具依赖；可选 AI 辅助排版默认关闭，关闭时零网络请求。'
    ],
    bullets: [
      'PDF 密码仅在本次转换内存中传递，绝不写入日志、历史、诊断包、配置备份或 PDF Recipe；Recipe 中的加密步骤每次执行时临时输入。',
      'AI API Key 经系统加密（safeStorage）存储，备份包导出时强制剔除全部密钥字段。',
      '主窗口启用 contextIsolation、sandbox 与 CSP，外链仅经 http/https 协议校验后交由系统浏览器打开。',
      '可选本地回环 API 默认完全关闭；开启后仅绑定 127.0.0.1 并使用加密 Bearer Token 鉴权。',
      '剪贴板仅在用户主动触发粘贴时读取，不后台轮询；临时文件写入系统临时目录并在应用退出时强制清理。',
      '插件一键导入复用 Zip Slip 与解压炸弹校验，导入后强制默认禁用，需在设置页显式信任启用。'
    ]
  },
  {
    id: 'plugins',
    title: '本地插件指引',
    paragraphs: [
      '支持在用户数据目录的 plugins/ 下放置带 plugin.json 的本地插件，扩展 post-processor 与 converter 能力。'
    ],
    bullets: [
      '新发现插件默认禁用，需在「设置 → 插件」阅读风险提示并显式启用后才会加载。',
      '一键导入（v3.4）：设置 → 插件支持从 .zip 或插件目录导入，自动校验 Zip Slip 与体积上限；导入后强制默认禁用，需显式启用信任。',
      'configSchema 可视化配置（v3.4）：plugin.json 可声明字符串 / 数字 / 布尔 / 下拉字段，设置页自动渲染表单，配置值持久化在 userData/plugin-configs.json 并以 ctx.config 注入插件。',
      '所有插件调用均有 try/catch 与超时隔离，单个插件异常不影响内置转换队列。',
      '「安全模式：禁用全部插件」可一键关闭所有插件。',
      '完整清单规范与接口示例见项目 docs/PLUGIN_GUIDE.md。'
    ]
  },
  {
    id: 'v4-workbench',
    title: 'v4.x 合规体检、工作流与规范包',
    paragraphs: [
      'v4.0~v4.6 在 100% 离线前提下，提供外发前合规体检、多节点工作流编排、团队规范包与自定义快捷键。'
    ],
    bullets: [
      'Pre-flight 合规体检 2.0：支持通用外发 / 法务合同 / 财务税务 / 研发密钥 4 套离线模板与附加敏感词；检出 PDF 未展平表单、隐藏元数据、危险外链、PNG/WebP/JPEG 元数据及 CSV 公式注入；支持导出 MD / HTML / JSON 报告与一键安全修复副本（绝不覆盖源文件）。',
      'Workflow Studio v2：按 steps[] 实际顺序与启停状态执行，支持 preflight 门禁阻断（block-on-high / warn-only），支持节点上移/下移排序与单条 .fcd-workflow.json 导入导出。',
      '团队规范包（.fcd-bundle.json）：设置 → 诊断可导出/导入预设、PDF Recipe、工作流与可选自定义快捷键；导入前支持 Dry-Run 预览与跳过/覆盖/重命名冲突策略，强制 stripSecrets。',
      '自定义快捷键：设置 → 系统集成支持编辑快捷键并实时检测冲突，持久化至 settings.json，全局监听、帮助弹窗与命令面板实时同步。',
      '本地 MCP Server 扩展至 20 个原子工具（含 audit_preflight / run_workflow / apply_preflight_safe_fixes），全部严格受 allowedDirs 白名单保护。'
    ],
    code: 'fcd preflight ./docs/file.pdf --profile dev-secrets --fail-on high --json\nfcd preflight ./docs/data.csv --fix-dir ./fixed --json\nfcd workflow export <id> -o my.fcd-workflow.json\nfcd bundle export team.fcd-bundle.json'
  },
  {
    id: 'v5-workbench',
    title: 'v5.x 全能离线工作台、骑缝章与自动化闭环（v5.0~v5.3）',
    paragraphs: [
      'v5.0~v5.3 补齐法务招投标、演示文稿、表格分析、数据校验与跨平台归档的全端可视化能力，打通热文件夹/定时归档与 Workflow Studio v2 交付闭环、提供一键行业模板，并同步 25 工具 MCP Server 与团队规范包 3.1。'
    ],
    bullets: [
      'PDF 工具箱扩展至 26 项：新增封面与可点击目录页、深度结构分析、双 PDF 并排对照、PDF 骑缝章（支持左右边缘、跳过封面/封底与高度透明度调节）；左侧菜单支持实时搜索过滤与星标置顶常用工具。',
      '文档工具扩展至 18 项：新增 Office/EPUB 净化与合规交付 ZIP 封包、表格字段画像与列级匿名化、表格分组汇总（支持导出 MD/CSV/XLSX）、文本/OCR 清洗、语义数据 Diff + 轻量 Schema 推断批量校验、离线静态知识库 ZIP、目录树盘点、图片联系表、Markdown 单文件离线幻灯片及跨平台文件名体检与两阶段安全修复。',
      'Workflow Studio v2 端到端闭环：新增「安全净化副本（preflight-fix）」与「交付封包 ZIP（delivery-package）」节点，可自动串联转换 → PDF 精修 → 合规体检 → 隐私净化 → 合规封包。',
      '命令面板与接力全量同步：Ctrl/Cmd + K 支持检索直达全部 v5.x 工具；继续处理（SendTo）支持全部 v5.x 面板路径预填；本地 MCP Server 扩展至 25 个原子工具。'
    ],
    code: [
      'fcd pdf seam-stamp ./contract.pdf --stamp ./seal.png -o ./stamped.pdf --skip-first',
      'fcd slides ./deck.md -o ./deck.html --title "Q4 Review"',
      'fcd table-summary ./sales.xlsx --column Dept --query Amount --json',
      'fcd schema-validate ./sample.json ./target.json --json',
      'fcd filename-lint ./archive --json'
    ].join('\n')
  },
  {
    id: 'faq',
    title: '排障 FAQ',
    paragraphs: ['遇到问题时可先按以下清单自查。'],
    bullets: [
      '转换失败：确认文件未加密或已输入正确密码；加密 PDF 需在设计支持解密的工具中先解除限制。',
      '历史记录丢失：历史默认保留 30 天或 500 条，收藏项免裁剪；可通过配置备份恢复。',
      '拖入无反应：确认格式在支持矩阵内，且当前没有正在进行的转换任务。',
      '诊断信息：在「设置 → 诊断」导出诊断包，检查前请确认其中不含任何密钥与密码。'
    ]
  }
];
