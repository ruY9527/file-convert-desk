# 文件转换助手

一款跨平台桌面应用，支持 PDF、DOCX、Markdown、HTML、TXT、RTF、Excel（.xlsx/.csv/.tsv）、PPT（.pptx）、EPUB、EML 邮件、OpenDocument（.odt/.ods/.odp）、字幕（.srt/.vtt）、大纲与日程通讯录（.opml/.ics/.vcf）、结构化数据（.json/.yaml/.xml）与 PNG/JPG/WebP/SVG/BMP 图片等 28 种常见格式之间的相互转换，并内置 PDF 工具箱、文档工具集（字数统计 / 长文拆合 / Diff / 离线 OCR）与自动化工作流。核心转换 100% 离线运行、无外部系统依赖；可选 AI 辅助排版与主动 URL 归档均为显式用户触发，默认关闭、零网络请求。旧版二进制 `.doc/.xls/.ppt` 与音视频/CAD/DRM 电子书不在支持范围内。

## 支持格式矩阵

| 源格式 | 可导出目标 |
|--------|-----------|
| PDF | DOCX / MD / HTML / TXT / CSV / XLSX / EPUB / PNG / JPG / WebP |
| DOCX / MD / HTML / TXT / RTF | PDF / DOCX / MD / HTML / TXT / CSV / XLSX / EPUB |
| EML 邮件 | PDF / DOCX / MD / HTML / TXT / CSV / XLSX / EPUB |
| XLSX / CSV | PDF / DOCX / MD / HTML / TXT / CSV / XLSX |
| PPTX / EPUB | PDF / DOCX / MD / HTML / TXT |
| PNG / JPG / WebP / SVG / BMP | PNG / JPG / WebP / BMP / PDF（SVG 清洗后 1x~4x 光栅化或矢量 PDF；图片互转与多图合成） |
| SRT / VTT 字幕 | SRT ↔ VTT（时间轴偏移钳位）/ TXT / MD / DOCX / PDF / HTML |
| OPML 大纲 | MD（缩进列表 / H1-H6 标题）/ HTML / PDF / DOCX / TXT；Markdown → OPML |
| ICS 日历 / VCF 名片 | CSV / XLSX / HTML / PDF |
| ODT / ODS / ODP | ODT → DOCX / PDF / MD / HTML / TXT；ODS → XLSX / CSV / MD / HTML / PDF / JSON / YAML / XML / TSV；ODP → MD / HTML / PDF / DOCX / TXT |
| JSON / YAML / XML / TSV | JSON / YAML / XML / TSV / CSV / XLSX / MD / HTML / PDF（Pretty / 压缩、对象数组展平、表格反导） |

> 具体能力以应用内「转换设置 → 能力表」为准；源格式自动过滤自身并标注推荐目标格式。全部 28 种格式由策略注册表驱动，四语言界面同步。

## 功能特性

- **格式互转**：基于策略注册表与动态能力表，源格式自动过滤自身并标注推荐目标格式
- **批量转换**：支持同时选择多个文件，默认并发 2，逐项显示实时状态，支持中途取消与失败项一键重试
- **逐文件配置**：每个文件可独立选择目标格式和保存路径，一键统一目标格式
- **拖拽与文件夹扫描**：拖入文件或整个文件夹，递归扫描受支持格式（过滤不支持文件、上限 500）
- **扫描件 PDF 支持**：自动识别扫描件 PDF，以图片方式嵌入目标文档；加密 PDF 支持密码弹窗重试（密码不持久化）
- **乱码自动修复**：`chardet` + `iconv-lite` 自动检测 GBK/GB18030，修复中文文本与 CSV 乱码
- **排版与主题**：页面大小、方向（宽表格推荐横向）、页边距、三套内置 PDF 主题（简洁文档 / 学术论文 / 深色代码）
- **预览与对比**：单页只读预览（PDF 前 5 页 / HTML 沙箱 / DOCX / MD / TXT / 表格），以及左右分屏拖拽「前后对比」
- **预设与多语言**：4 套内置预设 + 自定义预设 JSON 导入导出；简体中文 / 繁體中文 / English / 日本語，首次启动按系统语言自动匹配
- **配置迁移**：`schemaVersion: 2` 平滑迁移 v1.x，迁移前自动备份 `settings.v1.bak.json` / `history.v1.bak.json`
- **可选 AI 辅助排版**：默认关闭、零请求；兼容 OpenAI Chat Completions（含本地 Ollama / LM Studio），API Key 经 `safeStorage` 加密，支持 `fix-ocr` / `structure-md` / `repair-table` / `summarize`，输出必须经 Diff 对比点击「应用修改」后才写入，绝不静默改写
- **热文件夹自动转换**：规则启停、禁止输入/输出目录相同或互相嵌套、忽略临时/隐藏文件、800ms 两次 `stat` 稳定检测、指纹去重、系统通知与历史记录
- **PDF 工具箱**：合并、拆分/按页码提取、中文水印、元数据读取/编辑/隐私清空、按一级书签拆分（无书签时友好引导）；主转换链路保留基本元信息
- **PDF 转图片（v2.2）**：`PDF → PNG / JPG`，页码范围、1.5x/2x/3x 分辨率、JPG 质量，支持散装目录 / ZIP 打包 / 纵向长图拼接（超 16000px 安全拦截）
- **页面可视化整理与加密（v2.2）**：低分辨率懒加载缩略图网格、拖拽重排/旋转/删除/反选；设置打开密码与已知密码移除密码（纯 JS `pdf-lib-with-encrypt`，密码不落盘）
- **命名模板与目录保持（v2.2）**：`{name}`/`{target}`/`{date}`/`{datetime}`/`{index:03d}` 占位符与实时预览、非法字符清洗；批量扫文件夹可保留相对目录层级（防路径穿越）
- **打印级排版与串联流水线（v2.2）**：PDF 页眉/页脚/页码、自定义 CSS（剔除外部网络引用）、DOCX 字体/字号/行距/中文首行缩进 2 字符（仅正文）；主转换后合并 PDF / 打包 ZIP / 打开目录，工具箱「合并→水印→加密」一键串联
- **诊断日志与配置备份（v2.2）**：滚动写入脱敏日志、导出脱敏诊断包；配置一键 `.zip` 备份/恢复（强制剔除密钥字段，恢复前自动备份原文件）
- **图片转 PDF 与 PDF 压缩（v2.3）**：PNG/JPG/WebP 批量合成（拖拽排序、适应原图/A4/Letter、横竖自动适配、JPG 质量）；PDF 轻度/均衡/极限三档压缩，含体积增大自动回退保护与「文字不可选中」提示
- **Markdown 富媒体离线渲染（v2.3）**：离线 KaTeX 数学公式（字体内联 data URI）、highlight.js 常用语言子集代码高亮、Mermaid 流程图经隐藏 Chromium 渲染为矢量 SVG（语法错误/超时优雅降级为原始代码并写入体检报告）
- **PDF 办公进阶小工具与体检报告（v2.3）**：疑似空白页检测（仅高亮、用户确认后删除）、直接叠加页码、2 合 1 / 4 合 1 N-up 拼版；结果页可展开查看体积变化、耗时与非致命告警
- **深色模式**：跟随系统 / 浅色 / 深色三态切换，语义化设计令牌收敛，防启动白屏闪烁；UI 主题与 PDF 打印主题解耦（默认导出仍为白底可打印样式）
- **进程隔离与统一队列**：`utilityProcess.fork()` 后台 Worker 池接管手动批量、热文件夹与悬浮窗任务，可配置并发 1/2/4、单任务超时与心跳续期、取消任务、Worker 异常退出自动重启
- **命令行与系统集成**：零重型框架的 `fcd` CLI（`convert` / `batch` / `formats` / `stats` / `diff` / `project list|run` / `pdf merge|split|compress|watermark` / `presets list` / `mcp`、`--json`、退出码 0/1/2）；可选迷你悬浮窗全局快捷键与 Windows 用户级右键菜单（均默认关闭，无需管理员权限）；完整无障碍支持（键盘触发、`aria-live`、模态框焦点陷阱与恢复）
- **人因布局与视觉精修（v2.6）**：52px 精简顶栏、统一线性矢量图标与控件高度阶梯、窗口级全局拖拽、侧边栏折叠与队列角标、`Ctrl/Cmd + 1~6` 导航快捷键、历史搜索筛选与相对时间、设置页左右对齐行
- **文档工具集（v2.7）**：跨格式字数统计（中英混排、预计阅读时长、CSV/MD 导出）、长文按标题/字数/段落安全拆合（不破坏代码块）、文档 Diff（行级 + 词级、忽略空白/空行/大小写、并排/统一视图与 HTML/PDF 报告）、离线 OCR（Tesseract.js WASM、语言包本地导入、低置信度行高亮与「下一处待校对」跳转）；统一收口至侧边栏「文档工具」入口与「查看更新日志」
- **压缩包与归档（v2.8）**：`.zip` 直拖直转（防 Zip Slip 与解压炸弹、可选重新打包）、`.eml` 邮件离线解析与附件安全导出、网页 URL 离线保存（仅主动提交公开 http/https、阻断内网与登录墙）、PDF 双栏阅读顺序与启发式表格重建、定时归档任务（应用运行期间轮询、退出不留后台进程）；历史支持星标/标签/备注与 CSV/JSON 导出
- **Pre-3.0 稳定化（v2.9）**：主进程 IPC 按领域拆分、PDF 工具箱与重型面板按需懒加载、Vite 依赖拆包、Electron 安全基线加固（CSP / 导航与外链协议校验 / 沙箱 / 敏感信息防泄漏复核）、`build.files` 瘦身；纯结构重构，零新增业务功能与零行为变更
- **正式稳定版与开放生态（v3.0）**：全新安装 3 步引导（语言 → 主题 → 默认保存位置，可跳过，老用户不打扰）；项目级「一键构建」工作区（`mtimeMs + size` 增量复跑、强制全量重跑、`.fcd-project.json` 导入导出）；轻量本地插件机制（默认禁用、显式信任、超时/异常隔离、安全模式一键禁用，见 `docs/PLUGIN_GUIDE.md`）；可选本地回环 API（默认关闭、仅 `127.0.0.1` + 加密 Bearer Token）；内置可搜索的离线使用手册；Windows Portable 便携版与 macOS 多架构分发
- **全场景新格式矩阵扩展（v3.1）**：字幕 `.srt/.vtt` 时间轴偏移与文稿合并；`.svg` 安全清洗后 1x~4x 光栅化 / 矢量 PDF 与 PNG/JPG/WebP/BMP 互转；`.opml` ↔ Markdown 与 `.ics/.vcf` 中文解码直出表格；`.odt/.ods/.odp` 零重型依赖离线读取（超大重复空列保护）；JSON/YAML/XML/TSV/CSV 互转、深度受限对象数组展平与表格反导 JSON/YAML
- **全局任务中心与防重复转换（v3.2）**：可视化队列抽屉与侧栏状态胶囊、暂停/恢复/置顶/重试/清理；`mtimeMs + size` 指纹强去重与近期已完成软提醒，后台来源严格静默去重
- **极速触达与本地 MCP 生态（v3.3）**：`Ctrl/Cmd + K` 命令面板（中文 / 英文 / 拼音首字母直达任意功能）；3 个官方示范插件（`plugins-examples/`，默认不启用）；默认关闭、白名单保护的本地 MCP Server（`fcd mcp`，7 个原子工具 + 一键复制客户端配置）；批量完成聚合通知与 Windows Jump List / macOS Dock 快捷入口
- **生产力深度增强与全链路对齐（v3.4）**：离线 OCR 2.0（扫描件 PDF 逐页识别、可检索双层 PDF / MD / DOCX / TXT、页码范围、进度取消与多图批量 OCR）；PDF 水印/压缩/加页码/加密/元数据清空批量模式与可勾选排序、可保存复用的 PDF Recipe（密码不落盘）；`Ctrl/Cmd + V` 剪贴板即贴即转（截图与 JSON/YAML/XML/CSV/HTML/MD/TXT 自动嗅探，退出清理临时目录）；`fcd` 新增 `formats` / `stats` / `diff` / `project` / `pdf` 子命令与 MCP 10 个原子工具（`run_project` 逐源白名单校验）；插件一键导入（`.zip`/目录，Zip Slip 防护、默认禁用）与 `configSchema` 动态配置；文档内嵌图片一键提取（DOCX/PPTX/EPUB/PDF，SHA-256 去重，文件夹或 `.zip`）
- **批量文档生成、PDF 排版精修与跨格式检索（v3.5）**：PDF 合并自动生成中文书签（UTF-16BE BOM）与 1~3 级可视化书签编辑器（Markdown 目录互导）；页面统一 A4/Letter/A3/B5 等比居中缩放与 mm/% 四边裁切（奇偶页/页码范围，接入 PDF Recipe）；离线模板批量生成 Mail Merge（DOCX/MD/HTML 模板 + XLSX/CSV/JSON 数据，`{{字段}}` 纯变量替换、DOCX 跨 run、缺失字段校验、实时行预览、命名模板防穿越、ZIP 打包）；跨格式全文检索与安全批量替换（PDF/DOCX/XLSX/PPTX/EPUB/MD/HTML/TXT/CSV/JSON/YAML，ReDoS 守卫、CSV/MD 导出、Dry-Run Diff、仅写入独立副本目录）；`fcd` 新增 `mail-merge` / `search` / `pdf normalize` / `pdf merge --auto-bookmarks`，MCP 扩展至 12 个原子工具，`App.tsx` 拆分为 `AppModals` / `MainContent` 并新增四语言 i18n 全量一致性守卫。
- **PDF 表单与视觉比对、离线表格工坊与媒体精修（v3.6）**：PDF AcroForm 表单读取/填写/Flatten 展平、数据表批量填表（含 ZIP 打包）与多表单汇总导出 CSV/XLSX/JSON；PDF 逐页像素级视觉对比（红蓝高亮、容差调节、差异报告 PDF 导出）；离线表格数据工坊（Excel/CSV/TSV/JSON 多表纵向/多 Sheet 合并、按列值/行数拆分、去重清洗、防公式注入与 UTF-8 BOM 统一）；批量图片缩放/调质/水印与隐私去 EXIF/GPS（不覆盖原图）；文档工具升级 3 组左侧导航；`fcd` 新增 `pdf form` / `pdf visual-diff` / `table` 子命令，MCP 扩展至 15 个原子工具，`global.css` 完成 5 分片模块化。
- **数字出版、票据/法务精修与跨工具工作流（v3.8）**：PDF 批注与超链接离线提取（过滤危险协议，导出 Markdown / CSV / JSON）；跨文档连续贝茨编号（奇偶页镜像/跳过首页 + 索引 CSV）与证件（`85.6×54mm`）/ 发票（1/2/4/6/9 宫格）A4 一键拼版；多文档电子书生成器 Book Builder（自然数字序排章、封面与元数据，导出 EPUB 3 或带中文书签 PDF）；跨阶段工作流 Workflow Chain（转换预设 → PDF Recipe → SHA-256 存证并纳入配置备份）；MCP 扩展至 17 个原子工具。
- **Pre-4.0 稳定化与全链路对齐（v3.9）**：`fcd` 新增 `book` / `pdf annotations` / `pdf bates` / `workflow list|run`；`SendToMenu` 补齐 v3.8 接力项；`convert-ipc.ts` 拆出 `media-workflow-ipc.ts`；新增安全审计单测与 `plan/v4.0-QA手测清单.md`。
- **架构瘦身、E2E 防护网与自动化全链路贯通（v5.3.0）**：核心超大模块（`doc-search`、`src/cli`、`FileOrganizeView`、`PdfToolboxView`、`useConversion`）完成零回归模块化拆分；热文件夹与定时归档原生接通 Workflow Studio v2 管道（兼容既有预设），`WorkflowPanel` 提供 3 套一键行业模板；团队规范包 3.1 支持同步工具箱星标置顶（`pinnedTools`）；重建并扩充 Playwright Electron E2E 核心工作台用例，ESLint 报错清零并接入 CI 门禁，产出 `plan/v6.0-QA手测清单.md`。
- **全端闭环、工具箱导航提效与自动化生态对齐（v5.2.0）**：新增 `workbench-ipc.ts` 完成 `v5.1` 五大引擎全端 UI/IPC/CLI 闭环（PDF 骑缝章面板与 `fcd pdf seam-stamp`、MD 离线幻灯片面板、表格分组汇总导出 MD/CSV/XLSX、Schema 数组合并推断与批量校验、文件名体检与两阶段安全修复）；PDF 工具箱（26 项）与文档工具（18 项）新增左侧实时过滤与星标置顶；`Ctrl/Cmd + K` 与 `SendToMenu` 全量同步 `v5.0`~`v5.2` 并修复路径预填；Workflow Studio v2 新增 `preflight-fix` 与 `delivery-package` 节点；本地 MCP Server 扩展至 25 个原子工具；Local API 新增 `pdf/analyze` 与 `delivery/package`；官网与内置离线手册同步 `v5.2.0`。
- **PDF 骑缝章、MD 幻灯片、表格汇总、Schema 校验与文件名体检（v5.1.0）**：新增 `pdf-seam-stamp`（多页骑缝章）、`md-slides`（单文件离线 HTML 幻灯片）、`table-summary`（分组聚合统计）、`schema-validator`（轻量 Schema 推断与校验）、`filename-lint`（跨平台命名体检）及 `SendToMenu` `v5.0` 面板接力。
- **全能离线文档工作台 5.0（v5.0.0 里程碑）**：将 `v4.8`/`v4.9` 全部能力完成可视化 UI 化交付——PDF 工具箱新增「封面与目录 / 结构分析 / 并排对照」3 大面板，文档工具新增「净化与封包 / 表格脱敏 / 文本清洗 / 数据Diff与知识库 / 图片联系表」5 大面板，全部 `React.lazy()` 按需加载且四语言全量同步。
- **8 大离线生产力功能大扩展（v4.9.0）**：新增图片联系表拼图（PNG/PDF）、PDF 深度结构分析器、PDF 双文档并排对照合成、JSON/YAML/CSV 语义级 Diff、文本/OCR 清洗工坊、离线静态知识库打包器（目录/搜索/深浅色）、目录树与档案盘点报告，以及 `v4.8`/`v4.9` 全量 IPC 与 CLI 接线。
- **Office 隐私净化、PDF 封面目录、交付封包与表格匿名化（v4.8.0）**：新增 `.docx`/`.xlsx`/`.pptx`/`.epub` 元数据查看与安全清空（已接入 Pre-flight）、PDF A4 封面与可点击 `/Link` 目录页生成器、合规交付 `.zip` 封包中心（含 `SHA256SUMS.txt` / `MANIFEST.json` / `INDEX.md` / 体检报告）及表格字段画像与列级匿名化脱敏。
- **工作流模板透传与目录级合规扫描（v4.7.0）**：Workflow `preflight` 节点支持 `preflightProfile`（法务/财务/研发密钥门禁）；`fcd preflight <dir>` 支持递归扫描目录（上限 500 文件）；产出 `plan/v5.0-QA手测清单.md`。
- **单工作流全端流转与 MCP 20 工具里程碑（v4.6.0）**：`WorkflowPanel` 与 `fcd workflow export|import` 接通单条 `.fcd-workflow.json` 导出/导入；MCP 扩展至 20 个原子工具（新增 `apply_preflight_safe_fixes`）；内置离线手册同步 `v4.x` 章节。
- **安全修复自动化与单工作流导入导出（v4.5.0）**：`fcd preflight --fix-dir` 与 Local API `POST /api/v1/preflight/fix` 支持自动化生成安全修复副本；命令面板动态同步自定义快捷键；支持单条 `.fcd-workflow.json` 工作流导入导出。
- **合规规则模板引擎与备份修复（v4.4.0）**：修复 `backup-service.ts` 恢复遗漏 `workflows.json` 的缺陷；Pre-flight Audit 新增 4 套离线行业合规模板（通用 / 法务 / 财务 / 研发密钥）与自定义敏感词，打通 UI / CLI / MCP / Local API；团队规范包支持可选携带 `customShortcuts`。
- **运行时真实闭环与送检接力（v4.3.0）**：自定义快捷键在 `settings-store.ts` 持久化并由 `App.tsx` / `HelpModal.tsx` 动态生效；`LocalApiManager` 真实挂载 `workflows` 列表与执行器；`SendToMenu` 补齐「外发合规体检」一键接力。
- **工作台 UI 闭环、本地 API 对齐与四语言收口（v4.2.0）**：设置页新增团队规范包 `.fcd-bundle.json` 导出/导入与 Dry-Run 冲突预览、`ShortcutSettingsPanel` 自定义快捷键与实时冲突检测；`WorkflowPanel` 支持节点排序与单步启停；本地回环 API 新增 `workflows` 与 `preflight` 端点；四套语言包全量对齐。
- **合规体检 2.0、工作流闭环与全链路对齐（v4.1.0）**：Workflow Studio v2 按 `steps[]` 顺序与 `enabled` 状态执行并接通 `preflight` 门禁阻断；Pre-flight Audit 覆盖多格式正文敏感词、PDF 危险外链、PNG/WebP 元数据，支持 JSON 报告与安全修复副本；团队规范包支持 Dry-Run 预览与冲突策略；`fcd` 新增 `preflight` / `bundle`，MCP 扩展至 19 个原子工具。
- **本地文档自动化工作台 & 外发合规体检（v4.0.0 里程碑）**：新增外发前合规体检中心（Pre-flight Audit，敏感信息/PDF 表单与元数据/EXIF/CSV 公式注入，导出 MD/HTML 报告）；Workflow Studio v2 多节点管道（兼容 v3.x）；自定义快捷键与冲突检测；团队规范包 `.fcd-bundle.json`（强制 `stripSecrets`）。
- **工作流接力、书籍/归档精修与全量备份加固（v3.7）**：PDF 双页对开切分（横/竖切分、中缝 0.35~0.65、跳过封面/尾页、LTR/RTL、旋转页归一化）与骑马钉小册子拼版（补齐 4 的倍数页、A4/Letter 横向、左/右装订）；SHA-256 查重存证（先按大小分桶再流式哈希，导出 sha256sum/CSV，删除仅走回收站且默认不勾选）与安全批量重命名（Dry-Run 冲突检测、两阶段临时名中转防覆盖、一键撤销）；跨工具「继续处理 ▾」按扩展名推荐并预填跳转；配置备份 v3 覆盖 `projects.json` / `plugin-configs.json` 且兼容 v2，插件健康角标；本地回环 API 新增 `presets` / `projects/:id/run` / `pdf/merge` 与 60 req/min 滑动窗口限流（429，health 豁免）；`MCP_TOOLS` 拆分至 `mcp-tools-schema.ts`。
- **快捷键**：`Ctrl/Cmd + K` 打开命令面板，`Ctrl/Cmd + V` 粘贴剪贴板进入转换队列，`Ctrl/Cmd + 1~6` 切换导航，`Ctrl/Cmd + ,` 打开设置，`Ctrl/Cmd + B` 折叠侧边栏，`Ctrl/Cmd + O` 添加文件，`Ctrl/Cmd + Enter` 开始转换，`Esc` 关闭弹窗
- **完全离线**：核心转换引擎内嵌，无需网络连接；OCR 语言包与 URL 归档均为显式用户触发且不绕过登录/验证码
- **跨平台**：支持 macOS、Windows 与 Linux（AppImage / deb）

## 安装

```bash
npm install
# 若 Electron 二进制下载缓慢，可使用镜像：
# ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

## 开发

```bash
# 启动开发服务器（同时启动 Electron 主进程和前端热更新）
npm run dev

# 类型检查 / 构建 / 测试
npm run typecheck
npm run build
npm test -- --runInBand
```

## 构建

```bash
npm run electron:build:mac   # macOS 安装包（dmg + zip）
npm run electron:build:win   # Windows 安装包（nsis + zip）
npm run electron:build       # 所有平台
```

构建产物输出到 `release/` 目录。

## 支持的转换

真实能力由主进程策略注册表动态生成（`get-capabilities` IPC），前端下拉框据此过滤源格式自身。

| 源格式 | 可输出目标格式 | 说明 |
|--------|----------------|------|
| PDF | DOCX / MD / HTML / TXT / CSV / XLSX / EPUB | 文本版面恢复；扫描件自动渲染为图片嵌入；支持密码与页码范围 |
| DOCX | PDF / MD / HTML / TXT / CSV / XLSX / EPUB | 按目标格式按需读取，保留标题/列表/表格结构 |
| Markdown | PDF / DOCX / HTML / TXT / CSV / XLSX / EPUB | `markdown-it` 解析，支持表格提取，安全清洗 |
| HTML | PDF / DOCX / MD / TXT / CSV / XLSX / EPUB | `turndown` 转 Markdown，移除危险脚本与协议 |
| TXT | PDF / DOCX / MD / HTML / CSV / XLSX / EPUB | 编码自动检测，智能识别段落结构 |
| XLSX | PDF / DOCX / MD / HTML / TXT / CSV | 多 Sheet 分节，DOCX 原生表格，宽表格推荐横向 PDF |
| CSV | PDF / DOCX / MD / HTML / TXT / XLSX | 编码检测防 GBK 乱码，自动识别分隔符 |
| PPTX | PDF / DOCX / MD / HTML / TXT | 按 `presentation.xml` + `.rels` 顺序提取标题、正文、表格与演讲者备注 |
| EPUB | PDF / DOCX / MD / HTML / TXT | 按 `spine` 顺序读取并清洗章节，内联相对图片 |
| SRT / VTT | SRT / VTT / TXT / MD / DOCX / PDF / HTML | 时间轴偏移钳位 `>= 0`，去时间轴按句末标点合并自然段 |
| PNG / JPG / WebP / SVG / BMP | PNG / JPG / WebP / BMP / PDF | SVG 清洗脚本/外链后 1x~4x 光栅化或矢量 PDF；图片互转（可调质量与白底） |
| OPML / ICS / VCF | OPML → MD / HTML / PDF / DOCX / TXT；MD → OPML；ICS/VCF → CSV / XLSX / HTML / PDF | 双风格大纲互转，折行与 QUOTED-PRINTABLE UTF-8 中文解码 |
| ODT / ODS / ODP | ODT → DOCX / PDF / MD / HTML / TXT；ODS → XLSX / CSV / MD / HTML / PDF / JSON / YAML / XML / TSV；ODP → MD / HTML / PDF / DOCX / TXT | 复用 `jszip` + 安全 XML 解析，ODS 单行最多 256 列防重复列 OOM |
| JSON / YAML / XML / TSV | JSON / YAML / XML / TSV / CSV / XLSX / MD / HTML / PDF | Pretty / 压缩、8 层深度上限展平、表格首行作键反导 |

> 说明：
> - 生成 EPUB 时严格遵循 EPUB3 最小合法结构：`mimetype` 为首条目且无压缩 `STORE`，含 `container.xml`、`content.opf`、`nav.xhtml` 与分章 XHTML。
> - PPTX / Excel 转换只提取文字、表格、备注与结构，不还原复杂动画、精确图形排版或公式计算（Out of Scope）。

## 使用说明

1. **添加文件**：拖入文件或文件夹，或点击「选择文件」，一次最多 500 个。
2. **设置转换**：每个文件可单独选目标格式；也可用「全部转为」一键统一。展开「转换设置」可配置保存位置、冲突策略、页面大小/方向/页边距、PDF 主题、界面语言与转换预设。
3. **开始转换**：点击「开始转换」或按 `Ctrl/Cmd + Enter`。
4. **预览与对比**：结果页或历史记录中点「预览」，可提供源文件时点击「前后对比」左右分屏拖拽查看。
5. **可选 AI**：默认完全关闭。启用后填入 OpenAI 兼容服务地址与模型（本地 Ollama 可留空 API Key），勾选允许的任务，点击「测试连接」验证；转换后 AI 结果仅在 Diff 弹窗点击「应用修改」时写回。
6. **热文件夹**：添加规则选择监听与输出目录、绑定预设，点击「应用规则」启动；输入/输出目录不可相同或互相嵌套。退出应用时自动释放全部监听。
7. **PDF 工具箱**：在标签页中切换「PDF 工具箱」，使用合并、拆分/提取、水印、元数据编辑、按书签拆分、PDF 转图片、页面整理、加密/去密码、串联流水线等子功能。
8. **系统集成（可选）**：在「转换设置 → 系统集成」中设置迷你悬浮窗全局快捷键（留空关闭）或启用 Windows 用户级右键菜单，均默认关闭；同处可导出脱敏诊断包与配置备份/恢复。

## 命令行（CLI）

构建后可直接运行 `fcd`（`package.json` 已配置 `bin.fcd` → `dist/cli/index.js`）：

```bash
fcd convert input.md -t pdf [--out DIR] [--preset NAME] [--json]
fcd batch ./docs -t pdf [--concurrency 2] [--json]
fcd presets list [--json]
```

`--json` 时标准输出仅包含合法 JSON，进度信息走标准错误；退出码 `0` 全部成功、`1` 参数/环境错误、`2` 部分失败。

## 技术栈

- **Electron 28** - 桌面应用框架（隐藏 `BrowserWindow` + `printToPDF` 输出真 PDF；`safeStorage` 加密密钥；`utilityProcess.fork()` 进程隔离；`nativeTheme` 深色模式）
- **React 18** + **TypeScript** - 前端
- **Vite 5** - 构建工具
- **pdfjs-dist** - PDF 解析与书签大纲（`getOutline()`）
- **pdf-lib** - PDF 合并/拆分/水印/元数据读写/页面整理（v2.1 新增）
- **pdf-lib-with-encrypt** - 纯 JS 零原生编译的 PDF 加密/解密（v2.2 新增，按需加载）
- **mammoth** - DOCX 解析
- **markdown-it** / **turndown** - Markdown 解析与 HTML 转 Markdown
- **docx** - DOCX 生成
- **xlsx** (SheetJS) - `.xlsx` / `.csv` 读写
- **jszip** + **fast-xml-parser** - `.pptx` / `.epub` 解包与轻量 XML 解析
- **chardet** + **iconv-lite** - 编码检测与 GBK/GB18030 解码
- **@napi-rs/canvas** - Node.js 端 PDF 页面渲染（扫描件处理）

## 项目结构

```
file-convert-desk/
├── src/
│   ├── main/              # Electron 主进程（IPC、PDF 渲染、设置/历史/预设、AI、热文件夹、Worker 队列、悬浮窗、右键菜单）
│   ├── cli/               # 零重型框架的命令行入口（fcd）
│   ├── renderer/          # React 前端
│   │   ├── components/    # UI 组件
│   │   ├── hooks/         # 转换队列与状态管理、模态框无障碍
│   │   ├── styles/        # 语义化设计令牌（tokens.css）
│   │   └── utils/         # 浏览器端转换与格式工具
│   ├── converter/         # 转换引擎（策略注册表 + 各格式适配器 + PDF 工具箱 + 安全清洗）
│   ├── i18n/              # 四语言包与 I18nProvider
│   ├── types/             # TypeScript 类型定义
│   └── renderer/public/   # 静态资源（pdf.worker.min.js）
├── tests/                 # Jest 单元测试（含 tests/golden/ 回归基准集）
├── release/               # 构建产物
└── package.json
```

## 打包体积审计

核心依赖磁盘占用（`node_modules`，Electron 28 与 pdfjs-dist 为大头；新格式依赖按需动态 `import()`）：

| 依赖 | 版本 | 磁盘体积 | 用途 |
|------|------|----------|------|
| electron | ^28.1.0 | ~254 MB | 运行时（开发依赖，不打入 asar 业务代码） |
| pdfjs-dist | ^4.0.379 | ~71.8 MB | PDF 解析（含 worker 与 cMaps） |
| xlsx | ^0.18.5 | ~7.15 MB | XLSX/CSV 读写（v2.0 新增，按需加载） |
| react-dom | ^18.2.0 | ~4.30 MB | 前端 |
| docx | ^8.2.3 | ~2.91 MB | DOCX 生成 |
| mammoth | ^1.6.0 | ~1.87 MB | DOCX 解析 |
| markdown-it | ^14.0.0 | ~1.64 MB | Markdown 解析 |
| jszip | ^3.10.2 | ~0.79 MB | PPTX/EPUB/ODT/ODS/ODP 解包（v2.0 引入，v3.1 复用） |
| yaml | ^2.9.1 | ~1.2 MB | YAML 解析与生成（v3.1 新增，按需动态加载） |
| iconv-lite | ^0.6.3 | ~0.33 MB | GBK/GB18030 解码 |
| fast-xml-parser | ^4.5.7 | ~0.19 MB | PPTX/EPUB/OPML/ODF/XML 安全解析（v2.0 引入，v3.1 复用，禁用 DTD/外部实体） |
| pdf-lib | ^1.17.1 | ~2.4 MB | PDF 合并/拆分/水印/元数据/整理（v2.1 新增，按需加载） |
| pdf-lib-with-encrypt | ^1.2.1 | ~20 MB | PDF 加密/解密（v2.2 新增，纯 JS 零原生编译，按需加载） |
| katex | ^0.16.11 | ~1.2 MB | 离线数学公式渲染（v2.3 新增，主进程按需加载，字体内联） |
| highlight.js | ^11.10.0 | ~1.5 MB | 代码语法高亮（v2.3 新增，仅注册常用语言子集） |
| mermaid | ^11.4.1 | ~83 MB | 流程图渲染（v2.3 新增，仅主进程隐藏 Chromium 按需加载本地 `mermaid.min.js`，不进前端产物） |

前端产物（Vite 构建，v2.9 拆包与懒加载优化后）：入口首屏 JS 约 196 KB（gzip 约 67 KB，优化前为 538 KB），`react-vendor` 约 142 KB、`markdown-vendor` 约 106 KB、`pdf-vendor` 约 365 KB 按依赖域拆分；`PdfToolboxView`、`DocToolsView`、`HistoryView`、`PreviewModal` 及 PDF 工具箱各子面板均按需懒加载；CSS 约 35 KB（gzip 约 6.6 KB）。`xlsx`、`jszip`、`fast-xml-parser`、`yaml`、`pdf-lib`、`pdf-lib-with-encrypt`、`katex`、`highlight.js`、`mermaid`、`mailparser`、`tesseract.js` 均为纯 JS 离线依赖，仅在对应操作时按需加载，不进入首屏；`@napi-rs/canvas` 用于 SVG 安全光栅化与图片互转（按需加载）；CLI 基于 Node 内置 `util.parseArgs`，零额外框架。

`electron-builder` 的 `build.files` 已收紧：仅打包 `dist/**/*` 与 `package.json`，排除 `*.map`、`*.d.ts`、`tests/`、`plan/`、`website/`、`coverage/`、`.github/`、`scripts/` 与 `*.test.js`。

CI/CD：`.github/workflows/ci.yml` 在 Windows/macOS 矩阵执行 `typecheck`/`build`/`test`；推送 `v*` Tag 时 `release.yml` 自动打包并生成 `SHA256SUMS.txt`，上传为 Draft Release 待人工确认发布。

> PDF 加密库选型：原生 `pdf-lib` 无法写入加密字典，对比 `@cantoo/pdf-lib`（26.3 MB + 额外依赖）与 `pdf-lib-with-encrypt`（20 MB、纯 JS、与 pdf-lib 1.x API 兼容、加密产物可被 `pdfjs-dist` 正常读取），最终选用后者并隔离验证后按需动态 `import()`。

## 许可证

MIT
