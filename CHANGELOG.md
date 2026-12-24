# 更新日志

本文件按版本记录「文件转换助手」的演进摘要；版本亮点亦可在应用内「帮助 → 查看更新日志」离线查看。所有核心转换 100% 离线运行，零遥测、零账号。

## v3.3.0 — 2026-12-24（极速触达与本地 MCP 生态版）

- **阶段 1 · `Ctrl/Cmd + K` 全局命令面板**：纯前端零新依赖，中文 / 英文 / 同义词 / 拼音首字母模糊匹配；覆盖快捷操作、14 个 PDF 子工具直达并自动切换子标签、文档工具、队列控制、设置分区、最近转换文件与自定义预设；复用 `useModalA11y` 与线性图标，支持 ↑↓ 循环、Enter 执行、Esc 关闭归位焦点。
- **阶段 2 · 3 个官方示范插件**：`plugins-examples/` 独立目录（不默认打包、不默认启用）提供 `zh-conv`（简繁常用字互转）、`sha256-checksum`（Node 内置 `crypto` 生成 `sha256sum` 兼容校验文件）、`image-size-guard`（`*_assets/` 大图体积巡检告警），附安装说明与 `plugin-loader` 联调测试验证异常隔离。
- **阶段 3 · 默认关闭、白名单保护的本地 MCP Server**：标准换行分隔 JSON-RPC 2.0 stdio，挂在 `fcd mcp`；暴露 7 个原子工具；默认 `enabled: false` + `allowedDirs: []`，所有路径经 `path.resolve` 严格白名单校验（Windows 大小写不敏感、防 `..` 穿越）；设置页提供启停、白名单管理与一键复制 MCP 客户端配置 JSON。
- **阶段 4 · 批量完成聚合通知与快捷菜单**：`1500ms` 窗口合并同批次完成/失败/取消为 1 条系统通知，点击聚焦窗口并展开任务中心；Windows `app.setUserTasks` Jump List 与 macOS `app.dock.setMenu` 注册 4 项高频入口，配合单实例锁切换页面。

## v3.2.0 — 2026-12-24（全局任务中心与防重复转换版）

- 全局任务队列可视化抽屉、侧栏状态胶囊、暂停/恢复/置顶/重试/取消/清理与来源徽章；`mtimeMs + size` 指纹强去重与近期已完成软提醒、后台来源严格静默去重、设置页开关与单元测试。

## v3.1.0 — 2026-12-24（全场景新格式矩阵扩展版）

坚持 100% 离线、零外部系统工具依赖，优先复用 `jszip` / `fast-xml-parser` / `@napi-rs/canvas` / Chromium `printToPDF`，仅新增轻量 `yaml` 依赖（按需动态加载），将支持格式从 14 种扩展至 28 种。

- **阶段 1 · 零新依赖快赢**：`subtitle-converter.ts` 支持 `.srt` ↔ `.vtt`（时间轴精确转换、`offsetMs` 整体偏移并钳位 `>= 0`）及去时间轴按句末标点合并为 TXT / MD / DOCX / PDF 文稿；`image-converter.ts` 支持 `.svg` 严格清洗（`<script>` / `on*=` / 外链 / DTD）后 1x~4x 光栅化 PNG / JPG / WebP / BMP 与矢量 PDF，PNG ↔ JPG ↔ WebP ↔ BMP 互转（纯 JS BMP 编解码）；`outline-pim-converter.ts` 支持 `.opml` ↔ Markdown（缩进列表 / H1-H6 标题双向）与 `.ics` / `.vcf`（含折行与 QUOTED-PRINTABLE UTF-8 中文解码）直出 CSV / XLSX / HTML / PDF。
- **阶段 2 · OpenDocument**：`odf-converter.ts` 复用 `jszip` + 安全 XML 解析，`.odt` 提取标题/段落/列表/表格输出 DOCX / PDF / MD / HTML / TXT，`.ods` 多工作表输出 SheetData[]（忽略行尾空重复列并限制单行最多 256 列防 OOM），`.odp` 提取幻灯片文本与备注复用演示文稿输出链路。
- **阶段 3 · 结构化数据**：`data-converter.ts` 支持 JSON / YAML / XML / TSV / CSV 互转（Pretty / 压缩），XML 禁用 DTD / 外部实体防 XXE；带 8 层深度上限的 `flattenObject` 将嵌套对象数组展平为 SheetData 直出 XLSX / CSV / MD 表格 / HTML / PDF，表格以首行作键反导 JSON / YAML。
- **阶段 4 · 全量注册与验收**：策略注册表精确声明全部新格式 `supportedTargets`，能力表驱动 UI 自动同步文件筛选器、`FORMAT_NAMES`、推荐目标与四套 i18n；补齐各阶段单元测试与安全红线用例。明确不做音视频转码、CAD/PSD、DRM 电子书与旧版 `.doc/.xls/.ppt`。

## v3.0.0 — 2026-12-23（正式稳定版 & 开放生态版）

定位：从「好用的单机转换工具」进化为 **「可一键增量复跑的项目工作台 + 可安全扩展的本地文档引擎」**，默认 100% 离线、零外部系统工具依赖、无公网暴露、无强制云端账号。

- **3 步极简首次引导**：全新安装（启动瞬间无 `settings.json` 且 `onboardingCompleted !== true`）弹出语言 → 主题 → 默认保存位置 3 步引导，右上角始终可跳过；老用户升级绝不弹窗；接入 `useModalA11y` 焦点陷阱。
- **项目级「一键构建」工作区**：`projects.json`（`schemaVersion: 1`）保存多套项目（名称、源路径列表、输出目录、`presetId`、`incremental` 与 `fileFingerprints`），支持 `.fcd-project.json` 导入导出；基于 `mtimeMs + size` 与目标文件存在性增量跳过未变动文件，需构建文件统一提交共享 `JobQueue`，提供「强制全量重跑」与「转换 X / 跳过 Y / 失败 Z」摘要；作为「自动化」页首要分区，不膨胀侧栏顶级导航。
- **轻量本地插件机制**：`userData/plugins/` 扫描 `plugin.json`，支持 `post-processor` 与 `converter` 接口；新发现插件默认禁用，仅「设置 → 插件」显式信任后加载；全部调用 `try/catch` + 超时隔离；提供「安全模式一键禁用全部插件」；附 `docs/PLUGIN_GUIDE.md`。
- **可选本地回环 API**：Node 内置 `http`、默认完全关闭（零监听）；开启后硬编码仅绑定 `127.0.0.1`，32 字节随机 Bearer Token 经 `safeStorage` 加密存储、`crypto.timingSafeEqual` 校验；`GET /api/v1/health`、`POST /api/v1/convert`、`GET /api/v1/jobs/:id`（脱敏输出），`before-quit` 彻底关闭；「设置 → 诊断」管理。
- **内置离线使用手册**：`DocsModal.tsx` 左侧目录 + 即时关键词搜索，覆盖格式矩阵、OCR 离线导入、CLI 示例、快捷键、隐私安全与插件指引，断网可查阅。
- **正式分发配置**：Windows `nsis` + `portable` + `zip`，macOS `dmg` + `zip`（`arm64` / `x64`、hardenedRuntime），Linux `AppImage` + `deb`；版本正式升至 `3.0.0`。

## v2.9.0 — 2026-12-23（Pre-3.0 稳定化冲刺）

纯结构重构、安全加固与性能审计，**不新增任何业务功能、不改变既有用户行为**。

- **主进程 IPC 按领域拆分**：`src/main/index.ts` 收敛至约 230 行，仅保留生命周期、窗口、托盘与 `registerAllIpc()`；96 个 IPC handler 按转换 / PDF / 历史预设 / 自动化 / 系统拆分至 `src/main/ipc/`，通过 `IpcContext` 注入依赖避免循环引用。
- **PDF 工具箱组件拆分**：`PdfToolboxView` 拆为 12 个独立子面板 + `FilePickerRow` / `ToolOutputBanner` 公共组件，外层 `React.lazy()` + `Suspense` 按需加载；收敛三处重复的 `formatBytes`。
- **Electron 安全基线**：主窗与悬浮窗补齐 `sandbox` / `webSecurity`，全部窗口 `contextIsolation: true` / `nodeIntegration: false`；主窗新增 `will-navigate` 与 `setWindowOpenHandler` 拦截，合法 `http:` / `https:` 外链经协议校验后交由 `shell.openExternal`；`index.html` 配置 CSP；关键 IPC 入参运行时校验；加固 `stripSecrets` 敏感键名匹配并复核 PDF 密码与 AI API Key 不写入日志/历史/诊断/备份。
- **构建体积优化**：`manualChunks` 按依赖域拆包，非首屏重型面板 `React.lazy()` 懒加载，`build.files` 收紧；入口首屏 JS 由约 538 KB 降至约 196 KB。
- **文档对齐**：`README.md`、`CHANGELOG.md`、`website/src/config/site.ts` 版本与格式矩阵对齐；产出 `plan/v3.0-QA手测清单.md`。

## v2.8.0 — 2026-12-23

- `.zip` 压缩包直拖直转（Zip Slip / 解压炸弹防护，可选重新打包）；历史收藏 / 标签 / 备注与 CSV / JSON 导出。
- `.eml` 邮件离线解析与附件安全导出；网页 URL 离线保存（阻断内网与登录墙，不绕过）。
- PDF 双栏阅读顺序与启发式表格重建；定时归档任务（应用运行期间轮询，退出不留后台进程）。

## v2.7.0 — 2026-12-23

- 跨格式批量字数统计、长文安全拆合、文档 Diff（行级 + 词级、HTML/PDF 报告）。
- 离线 OCR（Tesseract.js WASM、本地语言包、低置信度行高亮与校对跳转）；侧边栏「文档工具」统一入口与「查看更新日志」。

## v2.6.0 — 2026-12-23

- 人因布局与视觉精修：52px 顶栏、统一线性矢量图标与控件高度阶梯、全局拖拽、侧边栏折叠与队列角标、`Ctrl/Cmd+1~5/,/B` 快捷键、历史筛选与设置对齐行。

## v2.5.0 — 2026-12-23

- 离线隐私脱敏（手机号/身份证号正则扫描与脱敏副本）、Markdown/文本轻量编辑重导出、PDF 签名/印章/真实光栅化打码与坐标标注、可选后处理脚本钩子、首页纯本地统计。

## v2.4.0 — 2026-12-22

- 错误分类与用户友好提示、转换体检报告、快捷键与无障碍增强、稳定性与边界修复。

## v2.3.0 — 2026-12-22

- 图片转 PDF 与 PDF 三档压缩；Markdown 富媒体离线渲染（KaTeX / highlight.js / Mermaid 矢量 SVG）；空白页检测、页码叠加、N-up 拼版与体检报告。

## v2.2.0 — 2026-12-22

- PDF 转图片（PNG/JPG、散装/ZIP/长图）、缩略图可视化整理与加密解密、命名模板与目录层级保持、打印级页眉页脚与串联流水线、脱敏诊断日志与配置备份恢复。

## v2.1.0 — 2026-12-22

- PDF 工具箱：合并、按页码/书签拆分、中文水印、元数据读取/编辑/隐私清空。

## v2.0.0 — 2026-12-22

- 统一队列与 `utilityProcess` Worker 池、Excel/PPT/EPUB 支持、转换预设、热文件夹自动转换、可选 AI 辅助排版（默认关闭、Diff 确认后写回）、`fcd` 命令行、迷你悬浮窗与 Windows 右键菜单。

## v1.0.x ~ v1.2 — 2026-12-22

- 初始 Electron + React 桌面版：PDF / DOCX / Markdown / HTML / TXT 互转、批量转换、编码乱码修复、四语言与主题、配置迁移与 PDF 基础工具。
