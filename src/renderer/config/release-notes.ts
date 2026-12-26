/** 用户视角的版本亮点摘要（静态离线配置，无网络请求） */
export interface ReleaseNote {
  version: string;
  date: string;
  highlights: string[];
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '5.3.0',
    date: '2026-12-26',
    highlights: [
      '核心超大模块架构瘦身：doc-search 拆出 doc-search-extract 与 doc-replace 独立实现，src/cli 按命令域拆分为 pdf/workbench/automation 子模块，FileOrganizeView、PdfToolboxView 与 useConversion 完成子组件与子 Hook 瘦身（对外行为 100% 兼容）',
      '自动化工作流全链路贯通：热文件夹与定时归档任务原生支持绑定 Workflow Studio v2 管道（兼容既有预设模式），WorkflowPanel 新增 3 套一键行业场景模板',
      '团队规范包 3.1 支持可选同步与合并恢复工具箱常用星标置顶（pinnedTools），强制 stripSecrets 且向下兼容 v1/v2 规范包',
      '质量防护网升级：修复并扩充 Playwright Electron E2E 核心工作台用例，ESLint 报错清零并纳入 GitHub Actions CI 门禁，产出 v6.0 运行时升级 QA 手测清单'
    ]
  },
  {
    version: '5.2.0',
    date: '2026-12-25',
    highlights: [
      'v5.1 五大引擎全端 UI/IPC 闭环：PDF 骑缝章面板（支持左右边缘/跳首尾页与 fcd pdf seam-stamp）、MD 离线幻灯片面板、表格分组汇总（导出 MD/CSV/XLSX）、Schema 推断与批量校验、文件名规范体检与安全两阶段修复',
      '工具箱导航提效与全量修复：PDF 工具箱（26 项）与文档工具（18 项）新增左侧实时过滤与星标置顶；Ctrl/Cmd + K 与 SendTo 全面同步 v5.0~v5.2 全部面板与路径预填',
      'Workflow Studio v2 新增「安全净化副本」与「合规交付 ZIP 封包」节点，MCP Server 扩展至 25 个原子工具，Local API 新增 pdf/analyze 与 delivery/package',
      '官网配置、内置离线手册与四语言包全面对齐 v5.2.0'
    ]
  },
  {
    version: '5.1.0',
    date: '2026-12-25',
    highlights: [
      'PDF 骑缝章自动切片与多页盖章（合同/标书防替换）',
      'Markdown 一键编译为单文件离线 HTML 幻灯片（←/→ 翻页、深浅色、打印友好）',
      '表格分组汇总（count/sum/avg/min/max）、轻量 Schema 推断与校验、跨平台文件名规范体检',
      'SendToMenu 补齐 v5.0 新面板接力入口与 5 个新 CLI 子命令'
    ]
  },
  {
    version: '5.0.0',
    date: '2026-12-25',
    highlights: [
      'PDF 工具箱新增 3 大可视化面板：封面与目录、结构分析、双 PDF 并排对照',
      '文档工具新增 5 大可视化面板：净化与封包、表格脱敏、文本清洗、语义数据 Diff / 离线知识库、图片联系表',
      '全部新面板采用 React.lazy() 按需加载，四语言包（简中/繁中/英/日）全量同步'
    ]
  },
  {
    version: '4.9.0',
    date: '2026-12-25',
    highlights: [
      '图像与 PDF 扩展：多图网格联系表（PNG/A4 PDF）、PDF 深度结构分析器、双 PDF 并排对照合成',
      '数据与文本工坊：JSON/YAML/CSV 语义级 Diff、文本/OCR 多维清洗（断行合并/去重/标点/排序）',
      '知识库与档案盘点：离线静态文档站 ZIP（侧栏目录/即时搜索/深浅色）与目录树盘点报告',
      'v4.8 & v4.9 全部 13 个能力完成 IPC、preload、类型声明与 CLI 全链路接线'
    ]
  },
  {
    version: '4.8.0',
    date: '2026-12-25',
    highlights: [
      'Office / EPUB 隐藏元数据查看与隐私清空：补齐 .docx/.xlsx/.pptx/.epub 隐私盲区并接入 Pre-flight 自动修复',
      'PDF 封面页与可跳转目录页生成器：自动生成 A4 封面页与带 /Link 跳转注解的目录页并偏移正文页码',
      '合规交付封包中心（Delivery Packager）：一键生成含 SHA256SUMS / MANIFEST / INDEX 与合规报告的交付 ZIP',
      '表格字段画像与列级匿名化脱敏：自动推断字段类型/空值率/唯一值，支持按列掩码/邮箱/手机/哈希/删列脱敏'
    ]
  },
  {
    version: '4.7.0',
    date: '2026-12-25',
    highlights: [
      'Workflow preflight 节点支持行业规则模板（general / legal / finance / dev-secrets）',
      'CLI fcd preflight <dir> 支持递归目录扫描（上限 500 文件）与批量安全修复',
      '产出 plan/v5.0-QA手测清单.md，为 Electron 升级与 v5.0 做好全量回归准备'
    ]
  },
  {
    version: '4.6.0',
    date: '2026-12-25',
    highlights: [
      '单工作流全端流转：WorkflowPanel、IPC 与 fcd workflow export|import 全线支持 .fcd-workflow.json 导入导出',
      'MCP 扩展至 20 个原子工具：新增 apply_preflight_safe_fixes（白名单保护 + 绝不覆盖源文件）',
      '内置离线使用手册同步 v4.x 全套能力章节与 CLI 示例'
    ]
  },
  {
    version: '4.5.0',
    date: '2026-12-25',
    highlights: [
      'CLI 与 Local API 补齐安全修复副本：fcd preflight --fix-dir 与 POST /api/v1/preflight/fix',
      '命令面板（Ctrl/Cmd + K）动态同步用户自定义快捷键展示',
      '支持单条工作流 .fcd-workflow.json 导入导出（强制 stripSecrets 与规范化校验）'
    ]
  },
  {
    version: '4.4.0',
    date: '2026-12-25',
    highlights: [
      '修复备份恢复遗漏 workflows.json 的缺陷，完整闭环导出 → 恢复工作流配置',
      'Pre-flight 合规规则模板引擎：内置通用外发 / 法务合同 / 财务税务 / 研发密钥 4 套离线模板与自定义敏感关键词',
      'UI / CLI（--profile / --keywords）/ MCP / Local API 全链路支持合规规则模板',
      '团队规范包升级至 schemaVersion: 2，支持可选导出/导入自定义快捷键映射'
    ]
  },
  {
    version: '4.3.0',
    date: '2026-12-25',
    highlights: [
      '自定义快捷键全链路生效：settings.json 规范化持久化，App 全局监听与 HelpModal 帮助弹窗实时同步',
      'Local API 主进程宿主接线：真实挂载工作流列表与执行器（GET /api/v1/workflows 与 POST /api/v1/workflows/:id/run）',
      'SendToMenu 补齐「外发合规体检」接力入口，高频文档格式可一键送检',
      '新增 src/converter/doc-replace.ts 独立替换职责入口，零回归兼容既有接口'
    ]
  },
  {
    version: '4.2.0',
    date: '2026-12-25',
    highlights: [
      '团队规范包 UI 闭环：设置页支持一键导出/导入 .fcd-bundle.json、Dry-Run 差异预览与跳过/覆盖/重命名冲突策略',
      '自定义快捷键面板：新增 ShortcutSettingsPanel，支持编辑、实时冲突检测与恢复默认，持久化至 settings.json',
      'Workflow 可视化节点编辑：支持对已保存工作流进行节点上移/下移排序与单节点启停',
      'Local API 对齐 v4.1：新增 GET /api/v1/workflows、POST /api/v1/workflows/:id/run 与 POST /api/v1/preflight；四语言包全量对齐'
    ]
  },
  {
    version: '4.1.0',
    date: '2026-12-25',
    highlights: [
      'Workflow Studio v2 执行引擎闭环：按 steps[] 实际顺序与启停状态执行，接通 preflight 门禁节点（warn-only / block-on-high）并输出逐步执行摘要',
      'Pre-flight Audit 2.0：扩展覆盖 DOCX/XLSX/PPTX/EPUB/PDF 正文敏感词、PDF 危险外链、PNG/WebP 元数据块；新增 JSON 导出与安全修复副本（绝不覆盖源文件）',
      '团队规范包 2.0：支持 Dry-Run 差异预览与 overwrite / skip / rename 冲突策略，强制 stripSecrets',
      'CLI 与 MCP 全链路对齐：fcd 新增 preflight（--fail-on 门禁）与 bundle export|import；MCP 扩展至 19 个原子工具（audit_preflight、run_workflow）'
    ]
  },
  {
    version: '4.0.0',
    date: '2026-12-25',
    highlights: [
      '外发前合规与质量体检中心（Pre-flight Audit）：离线检测敏感隐私信息、PDF 未展平表单与隐藏元数据、JPEG EXIF 风险与 CSV 公式注入，支持导出 Markdown / HTML 报告',
      'Workflow Studio v2 多节点自动化管道：支持 steps[] 自由编排与启停，100% 向下兼容 v3.x 工作流',
      '自定义快捷键与冲突检测：新增 shortcuts.ts 规范化、冲突检测与默认映射',
      '团队规范包（.fcd-bundle.json）：一键导出/导入预设 + PDF Recipe + 工作流，强制 stripSecrets 绝不携带密钥'
    ]
  },
  {
    version: '3.9.0',
    date: '2026-12-25',
    highlights: [
      'CLI 全链路补齐：fcd 新增 book（EPUB 3）、pdf annotations、pdf bates 与 workflow list|run，统一 --json 输出',
      '工作流接力补强：SendToMenu 新增批注与链接提取、贝茨编号、电子书生成器推荐入口',
      '工程稳定化与 IPC 拆分：拆出 media-workflow-ipc.ts 瘦身 convert-ipc.ts，channel 命名与行为零变更',
      '安全基线复核与 v4.0 QA 手测清单就绪：新增安全审计单测与 plan/v4.0-QA手测清单.md'
    ]
  },
  {
    version: '3.8.0',
    date: '2026-12-25',
    highlights: [
      'PDF 批注与超链接离线提取：提取高亮/便签/文本标注与安全外链（过滤危险协议），导出 Markdown 读书笔记 / CSV / JSON',
      'PDF 跨文档贝茨编号与证件/发票 A4 拼版：多份合同连续编号（奇偶页镜像/跳过首页 + 索引 CSV）；身份证 85.6×54mm 真实比例拼版与发票 1/2/4/6/9 宫格 A4',
      '多文档电子书生成器（Book Builder）：多份 MD / DOCX / HTML / TXT 自然序排章、封面与元数据，一键生成 EPUB 3 或带中文书签 PDF',
      '跨阶段工作流（Workflow Chain）与 MCP 17 工具：串联转换预设 → PDF Recipe → SHA-256 存证并纳入配置备份；MCP 新增 extract_pdf_annotations / apply_bates_numbering'
    ]
  },
  {
    version: '3.7.0',
    date: '2026-12-25',
    highlights: [
      'PDF 双页对开切分与小册子拼版：支持横向 / 纵向对开、中缝比例 0.35~0.65 微调、跳过封面 / 尾页与 LTR / RTL 阅读顺序，自动归一化旋转页；骑马钉小册子补齐至 4 的倍数页，支持 A4 / Letter 横向双面与左 / 右装订页序',
      'SHA-256 查重存证与安全批量重命名：先按文件大小分桶再流式哈希，分组后导出 sha256sum / CSV 清单，删除仅走回收站（默认不自动勾选任何文件）；重命名先 Dry-Run 冲突检测，两阶段临时名中转防覆盖并支持一键撤销',
      '跨工具「继续处理 ▾」工作流接力：转换结果、PDF / 文档工具输出栏、历史记录与任务中心按扩展名精准推荐后续工具，一键跳转并自动预填路径',
      '全量备份 v3 与插件健康诊断：备份纳入 projects.json 与 plugin-configs.json 且强制剥离密钥、向下兼容 v2 备份包；插件卡片以紧凑角标展示调用次数 / 失败数 / 平均耗时与最近错误；本地回环 API 新增 presets / projects run / pdf merge 端点与 60 req/min 滑动窗口限流（429，/api/v1/health 豁免）'
    ]
  },
  {
    version: '3.6.0',
    date: '2026-12-25',
    highlights: [
      'PDF 表单（AcroForm）全能工具：读取/填写并一键 Flatten 展平防篡改、数据表批量填表（含 ZIP 打包与路径安全校验）、多份已填 PDF 表单汇总导出 CSV / XLSX / JSON',
      'PDF 逐页视觉对比（Visual PDF Diff）：逐页像素级比对并高亮印章/签名/排版差异，支持容差调节、仅看差异页、并排/叠加切换与差异报告 PDF 导出',
      '离线表格数据工坊：Excel / CSV / TSV / JSON 多表纵向或多 Sheet 合并、按列值或固定行数拆分（可选 ZIP）、按列去重清洗、防公式注入转义与 UTF-8 BOM 统一',
      '批量图片精修去 EXIF 与文档工具分组导航：批量缩放/调质/水印并彻底剥离 EXIF/GPS 元数据（不覆盖原图）；文档工具升级为 3 组左侧导航；CLI 与 MCP 同步扩展至 15 个原子工具，global.css 完成模块化拆分'
    ]
  },
  {
    version: '3.5.0',
    date: '2026-12-24',
    highlights: [
      'PDF 书签引擎与页面精修：合并 PDF 自动生成一级书签（UTF-16BE BOM 中文零乱码），可视化书签编辑器支持 1~3 级增删改与 Markdown 目录互导；统一 A4 / Letter / A3 / B5 居中缩放与 mm / % 四边裁切，接入 PDF Recipe 流水线',
      '离线模板批量生成（Mail Merge）：DOCX / MD / HTML 模板 + XLSX / CSV / JSON 数据表批量生成 PDF / DOCX / HTML / MD，支持实时行预览、缺失字段校验、行字段命名模板、ZIP 打包与 DOCX 跨 run 占位符替换',
      '跨格式离线全文检索与安全替换：混合扫描 PDF / DOCX / XLSX / PPTX / EPUB / MD / HTML / TXT / CSV / JSON / YAML；正则长度与嵌套量词 ReDoS 防护；导出 CSV / MD；批量替换先 Dry-Run Diff 预览，仅写入独立副本目录',
      'CLI 与 MCP 扩展：fcd 新增 mail-merge / search / pdf normalize 与 pdf merge --auto-bookmarks；MCP 扩展至 12 个原子工具（search_documents / mail_merge，严格白名单）；App.tsx 拆分为 AppModals / MainContent，新增四语言 i18n 全量一致性守卫测试'
    ]
  },
  {
    version: '3.4.0',
    date: '2026-12-24',
    highlights: [
      '离线 OCR 2.0：扫描件 PDF 逐页识别并导出可检索双层 PDF / MD / DOCX / TXT，支持页码范围、进度取消与多图批量 OCR',
      'PDF 工具箱批量模式与可编排 Recipe：水印 / 压缩 / 加页码 / 加密 / 元数据清空多文件批量处理，流水线可勾选排序并保存复用（密码不落盘）',
      'Ctrl/Cmd + V 剪贴板即贴即转：自动嗅探截图与 JSON / YAML / XML / CSV / HTML / MD / TXT 文本进入转换队列，退出自动清理临时目录',
      '全链路能力对齐：fcd 新增 formats / stats / diff / project / pdf 子命令，MCP 扩展至 10 个原子工具；插件一键导入（默认禁用）与 configSchema 动态配置；文档内嵌图片一键提取'
    ]
  },
  {
    version: '3.3.0',
    date: '2026-12-24',
    highlights: [
      'Ctrl/Cmd + K 全局命令面板：中文 / 英文 / 拼音首字母模糊搜索，1 秒直达任意 PDF 子工具、文档工具、任务中心、设置与最近文件',
      '3 个官方示范插件：简繁互转、sha256sum 存证校验文件、图片体积巡检（独立 plugins-examples/，默认不启用）',
      '默认关闭、白名单保护的本地 MCP Server：7 个原子工具，一键复制客户端配置 JSON，越界路径一律拒绝',
      '批量完成聚合系统通知（1500ms 合并为 1 条）与 Windows Jump List / macOS Dock 快捷入口'
    ]
  },
  {
    version: '3.2.0',
    date: '2026-12-24',
    highlights: [
      '全局任务中心：可视化队列抽屉、侧栏状态胶囊、暂停/恢复/置顶/重试/清理与来源徽章',
      '防重复转换：mtimeMs + size 指纹强去重与近期已完成软提醒，后台来源严格静默去重'
    ]
  },
  {
    version: '3.1.0',
    date: '2026-12-24',
    highlights: [
      '字幕与逐字稿：.srt ↔ .vtt（支持时间轴偏移与钳位），并可去时间轴合并为 TXT / MD / DOCX / PDF 文稿',
      '矢量与图片互转：.svg 安全清洗后导出 1x~4x PNG/JPG/WebP/BMP 与矢量 PDF；PNG ↔ JPG ↔ WebP ↔ BMP 互转',
      '大纲与日程通讯录：.opml ↔ Markdown 双向，.ics / .vcf 离线解析为 CSV / XLSX / HTML / PDF',
      'OpenDocument 开源办公格式：.odt / .ods / .odp 零重型依赖离线读取（超大重复列安全保护）',
      '结构化数据互转：JSON / YAML / XML / TSV / CSV 互转、嵌套对象数组扁平化导出表格，表格反导 JSON / YAML'
    ]
  },
  {
    version: '3.0.0',
    date: '2026-12-23',
    highlights: [
      '3 步极简首次引导（语言 → 主题 → 默认保存位置，可跳过），老用户升级不打扰',
      '项目级「一键构建」工作区：多项目保存、mtimeMs+size 增量复跑、强制全量重跑与 .fcd-project.json 导入导出',
      '轻量本地插件机制：默认禁用、显式信任、超时与异常隔离、安全模式一键禁用全部插件',
      '可选本地回环 API（默认关闭，仅 127.0.0.1 + 加密 Bearer Token）与内置离线使用手册',
      '正式分发配置：新增 Windows Portable 便携版与 macOS 多架构目标'
    ]
  },
  {
    version: '2.9.0',
    date: '2026-12-23',
    highlights: [
      'Pre-3.0 稳定化冲刺：主进程 IPC 按领域拆分、PDF 工具箱按需懒加载，冷启动更快、结构更清晰',
      'Electron 安全基线加固：补齐 CSP、导航与外链协议校验、沙箱隔离与敏感信息防泄漏复核',
      '构建体积优化：Vite 依赖拆包、非首屏面板懒加载、安装包排除规则收紧（零业务功能变更）'
    ]
  },
  {
    version: '2.8.0',
    date: '2026-12-23',
    highlights: [
      '.zip 压缩包直拖直转：安全解压（防 Zip Slip 与解压炸弹），勾选转换并可选重新打包为 *_converted.zip',
      '历史收藏、标签与备注：星标记录免于 30 天清理与 500 条上限，支持标签筛选与 CSV / JSON 导出',
      '.eml 邮件离线归档：解析邮件头、清洗正文与附件清单，可选安全导出附件',
      '网页 URL 离线保存：仅主动提交公开 http/https 链接，阻断内网与登录墙，提取正文复用离线转换管线',
      'PDF 双栏阅读顺序与启发式表格重建：通栏标题 → 左栏 → 右栏 → 页脚，单栏严格回退',
      '定时归档任务：应用运行期间按每日/间隔规则批处理新/改文件，退出不留后台进程'
    ]
  },
  {
    version: '2.7.0',
    date: '2026-12-23',
    highlights: [
      '文档对比：任意两份 PDF / DOCX / MD / TXT / HTML 跨格式差异对比，行级 + 词级高亮，并排/统一视图与差异跳转，可导出 HTML / PDF 报告',
      '长文拆合：按 H1/H2 标题、字数或段落数安全拆分（不破坏代码块），多文档按序合并并自动生成目录',
      '批量字数统计：中英混排准确计数、预计阅读时长，支持导出带 BOM 的 CSV / Markdown 清单',
      'OCR 低置信度校对：透传行级置信度，高亮低置信度行并支持「下一处待校对」快速跳转',
      '文档工具统一收口至侧边栏单个入口，保持界面清爽'
    ]
  },
  {
    version: '2.6.0',
    date: '2026-12-23',
    highlights: [
      '顶栏精简为 52px，控件高度阶梯统一，替换 Emoji 为线性矢量图标',
      '全局拖拽、侧边栏折叠与队列角标，补齐 Ctrl/Cmd + 1~5 / , / B 快捷键',
      '历史记录搜索筛选与设置页左右对齐行'
    ]
  }
];

export function getReleaseNote(version: string): ReleaseNote | undefined {
  return RELEASE_NOTES.find(note => note.version === version);
}
