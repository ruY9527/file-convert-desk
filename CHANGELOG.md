# 更新日志

本文件按版本记录「文件转换助手」的演进摘要；版本亮点亦可在应用内「帮助 → 查看更新日志」离线查看。所有核心转换 100% 离线运行，零遥测、零账号。

## v5.3.0 — 2026-12-26（架构瘦身、E2E 防护网与自动化全链路贯通版）

坚持 100% 离线、零新增依赖、绝不覆盖源文件、零遥测、零账号、不膨胀 6 项主侧边栏导航，100% 向下兼容 `v5.x` / `v4.x` 配置。

- **阶段 1 · 核心超大模块架构瘦身**：`src/converter/doc-search.ts` 拆出 `doc-search-extract.ts` 与 `doc-replace.ts` 独立实现（对外导出 100% 兼容）；`src/cli/index.ts` 按领域拆分为 `types.ts` 与 `commands/{pdf,workbench,automation}.ts`；`FileOrganizeView.tsx` 拆分为 `file-organize/{DedupeTab,BatchRenameTab,FilenameLintTab}.tsx`；`PdfToolboxView.tsx` 状态收敛至 `pdf-tools/usePdfToolboxState.ts`；`useConversion.ts` 拆出 `useConversionModals.ts` 与 `usePresetActions.ts`。
- **阶段 2 · E2E 防护网重建与 CI Lint 门禁**：修复 `tests/e2e/electron.e2e.ts` 6 导航断言并扩充命令面板、PDF 工具箱搜索、Pre-flight 合规体检与安全修复、规范包 Dry-Run 预览等核心用例；清理 `App.tsx` 与 `MainContent.tsx` 遗留的 24 处未使用变量 ESLint 报错（0 errors）并将 `npm run lint` 接入 `.github/workflows/ci.yml`。
- **阶段 3 · 自动化工作流贯通与规范包 3.1**：`WatchFolderRule` 与 `ScheduledTaskRule` 原生支持绑定 `Workflow Studio v2`（`actionType: 'workflow'` + `workflowId`，向下兼容 `presetId`），`settings-store.ts` 规范化持久化；`WorkflowPanel.tsx` 新增 3 套一键行业场景模板（法务外发合规交付 / 研发文档密钥体检 / 批量归档封包）；`bundle-service.ts` 支持可选同步与去重合并 `pinnedTools`。
- **阶段 4 · Pre-6.0 准备与全量收口**：产出 `plan/v6.0-QA手测清单.md`，同步四语言包（通过 `i18n-parity`）、`offline-docs.ts`、`release-notes.ts`、`website/src/config/site.ts`、`mcp-server.ts`、`package.json`（`5.3.0`）与 `README.md`。

## v5.2.0 — 2026-12-25（全端闭环、工具箱导航提效与自动化生态对齐版）

坚持 100% 离线、零新增依赖、绝不覆盖源文件、零遥测、零账号、不膨胀主侧边栏顶级导航。

- **阶段 1 · `v5.1` 五大引擎全端 UI/IPC 闭环与增强**：新增 `src/main/ipc/workbench-ipc.ts` 统一注册扩展工作台 IPC 并同步 `preload.ts` / `electron.d.ts`；PDF 工具箱新增 `SeamStampPanel`（支持左右边缘与跳过封面/封底）并补齐 `fcd pdf seam-stamp`；文档工具新增 `MdSlidesView`；`TableWorkbenchView` 新增「分组汇总」子标签并支持导出 MD/CSV（防公式注入）/XLSX；`DataDiffAndSiteView` 集成轻量 Schema 推断（数组多样本合并推断）与多文件批量校验；`FileOrganizeView` 新增「命名体检」模式及两阶段临时名安全修复。
- **阶段 2 · 工具箱搜索置顶、命令面板与 SendTo 全量修复**：`PdfToolboxView`（26 项）与 `DocToolsView`（18 项）左侧菜单顶部新增实时关键词过滤与常用星标置顶；`command-registry.ts` 全量补齐 `v5.0`~`v5.2` 全部工具；修复 `v5.0` 全部 8 个面板的 `pendingInputPath`/`externalPaths` 预填断层并在 `send-to.ts` 补齐骑缝章、并排对照（左/右）、文本清洗、MD 幻灯片与数据/Schema 校验接力。
- **阶段 3 · Workflow Studio v2 交付闭环 + MCP 25 工具 + Local API 对齐**：`workflow-store.ts` 与 `WorkflowPanel.tsx` 新增 `preflight-fix`（安全净化副本）与 `delivery-package`（交付封包 ZIP）节点；MCP Server 扩展至 **25 个原子工具**（新增 `analyze_pdf`、`build_delivery_package`、`summarize_table`、`validate_schema`、`lint_filenames`，严格白名单保护）；Local API 新增 `POST /api/v1/pdf/analyze` 与 `POST /api/v1/delivery/package`。
- **阶段 4 · 官网、离线手册与四语言收口**：同步 `website/src/config/site.ts`（`v5.2`）、`offline-docs.ts`、`release-notes.ts`、四套语言包（通过 `i18n-parity`）、`package.json`（`5.2.0`）与 `README.md`。

## v5.1.0 — 2026-12-25（PDF 骑缝章、MD 幻灯片、表格汇总、Schema 校验与文件名体检）

坚持 100% 离线、零新增依赖、绝不覆盖源文件、零遥测、零账号。

- **PDF 骑缝章自动切片（`pdf-seam-stamp.ts`）**：将印章图片等宽切片并加盖多页 PDF 右侧边缘，支持跳过封面、透明度与高度缩放。
- **Markdown 离线单文件幻灯片（`md-slides.ts`）**：`---` 分页编译为离线 HTML 演示文稿（`←/→` 翻页、进度条、深浅色切换、XSS 清洗）。
- **表格分组汇总（`table-summary.ts`）**：按分组列计算 `count`/`sum`/`avg`/`min`/`max` 并导出 Markdown 报表。
- **轻量 Schema 推断与校验（`schema-validator.ts`）**：从样本 JSON/YAML 推导 Schema 并离线校验缺失必填字段与类型错误。
- **跨平台文件名规范体检（`filename-lint.ts`）**：检出非法字符、Windows 保留名、尾随空格/句点、路径超长与大小写冲突。
- **全链路对齐**：`send-to.ts` 补齐 `v5.0` 新面板接力入口；`fcd` 新增 `slides`、`table-summary`、`schema-infer`、`schema-validate`、`filename-lint`；`package.json` 升至 `5.1.0`。

## v5.0.0 — 2026-12-25（里程碑正式版：全能离线文档工作台 5.0）

坚持 100% 离线、零新增依赖、零遥测、零账号，按需 `React.lazy()` 拆包，四语言全量一致。

- **PDF 工具箱新增 3 大可视化面板**：`CoverTocPanel`（A4 封面与可点击 `/Link` 目录页）、`PdfAnalyzerPanel`（结构分析、尺寸分布与优化建议）、`SideBySidePanel`（双 PDF 横向并排对照合成）。
- **文档工具新增 5 大可视化面板**：`DeliveryCenterView`（Office/EPUB 元数据查看与清空 + 合规交付 `.zip` 封包）、`TablePrivacyView`（表格字段画像与列级匿名化脱敏）、`TextCleanerView`（文本/OCR 清洗工坊）、`DataDiffAndSiteView`（语义数据 Diff / 离线静态知识库 ZIP / 目录树报告）、`ContactSheetView`（多图网格联系表 PNG/PDF）。
- **里程碑发布同步**：四套语言包、`package.json`（`5.0.0`）、`README.md`、`release-notes.ts` 与 `mcp-server.ts` 默认版本全部对齐 `5.0.0`。

## v4.9.0 — 2026-12-25（8 大离线生产力功能大扩展）

坚持 100% 离线、零新增外部/重型依赖、绝不覆盖源文件、零遥测、零账号。

- **阶段 1 · 图像与 PDF 核心扩展**：新增 `image-contact-sheet.ts`（多图网格联系表 PNG/A4 PDF）、`pdf-analyzer.ts`（深度结构分析与优化建议）、`pdf-side-by-side.ts`（双 PDF 横向并排对照合成）。
- **阶段 2 · 数据与文本工坊**：新增 `data-diff.ts`（JSON/YAML/CSV 语义级 Diff）与 `text-cleaner.ts`（合并断行、去重、去空行、标点规范、排序）。
- **阶段 3 · 知识库与档案盘点**：新增 `static-site-builder.ts`（离线静态知识库 `.zip` 打包，含目录、即时搜索、深浅色与 XSS 清洗）与 `dir-tree-report.ts`（ASCII 目录树与扩展名分布报告）。
- **阶段 4 · IPC / CLI 全链路对齐与发布同步**：将 `v4.8` & `v4.9` 全部 13 个新能力接入 `media-workflow-ipc.ts`、`preload.ts`、`electron.d.ts` 与 `fcd` CLI；`package.json` 升至 `4.9.0`，文档与测试同步更新。

## v4.8.0 — 2026-12-25（Office 隐私净化、PDF 封面目录、交付封包与表格匿名化）

坚持 100% 离线、零新增外部/重型依赖、绝不覆盖源文件、零遥测、零账号。

- **阶段 1 · Office / EPUB 元数据查看与隐私清空**：新增 `src/converter/office-metadata.ts`，支持 `.docx`/`.xlsx`/`.pptx`/`.epub` 隐藏元数据读取与安全清空副本；已接入 `preflight-audit.ts` 体检扫描与一键安全修复。
- **阶段 2 · PDF 封面页与可跳转目录页生成器**：新增 `src/converter/pdf-cover-toc.ts`，生成 A4 封面页与带可点击 `/Link` 跳转注解的目录页，自动偏移正文页码。
- **阶段 3 · 交付封包中心 & 表格字段画像与列级匿名化**：新增 `src/converter/delivery-packager.ts`（内置 `SHA256SUMS.txt` / `MANIFEST.json` / `INDEX.md` / 合规体检报告的交付 `.zip`）与 `src/converter/table-privacy.ts`（类型/空值/唯一值画像 + 按列 `phone`/`email`/`mask`/`sha256`/`clear`/`drop` 脱敏并防 CSV 公式注入）。
- **阶段 4 · CLI 全链路对齐与发布同步**：`fcd` 新增 `meta inspect|strip`、`package`、`table-privacy profile|mask`；`package.json` 升至 `4.8.0`，文档与单测同步更新。

## v4.7.0 — 2026-12-25（工作流模板透传、目录级合规扫描与 Pre-5.0 稳定化）

坚持 100% 离线、零新增依赖、零遥测、零账号，100% 向下兼容 `v4.x` / `v3.x`。

- **Workflow `preflight` 节点支持行业模板**：`WorkflowStep` 新增可选 `preflightProfile`（`general` / `legal` / `finance` / `dev-secrets`），`executeWorkflow` 执行体检节点时自动透传。
- **CLI 目录级递归体检**：`fcd preflight <dir>` 复用 `scanFolder`（上限 500 文件），支持对整个待外发目录执行合规扫描与 `--fix-dir` 批量修复。
- **Pre-5.0 准备**：新增 `plan/v5.0-QA手测清单.md`（涵盖 Electron 28 → 3x+ 升级评估与 `v4.x` 全量冒烟项）；`package.json` 升至 `4.7.0`，文档与全量测试同步验收。

## v4.6.0 — 2026-12-25（单工作流全端流转、MCP 20 工具里程碑与离线手册同步）

坚持 100% 离线、零新增依赖、零遥测、零账号，100% 向下兼容 `v4.x` / `v3.x`。

- **阶段 1 · 单工作流 `.fcd-workflow.json` 全端接线**：新增 `workflow-export` / `workflow-import` IPC 与 `preload` 封装；`WorkflowPanel.tsx` 增加单条导出与导入按钮；`fcd workflow` 新增 `export <id> -o <file>` 与 `import <file>`。
- **阶段 2 · MCP 20 工具里程碑**：新增第 20 个原子工具 `apply_preflight_safe_fixes`（严格校验 `allowedDirs` 白名单并拒绝同目录覆盖源文件）。
- **阶段 3 · 内置离线手册同步 `v4.x`**：`offline-docs.ts` 新增 `v4.x 合规体检、工作流与规范包` 章节；四语言包、`package.json`（`4.6.0`）、`README.md`、`release-notes.ts` 与测试同步更新。

## v4.5.0 — 2026-12-25（安全修复自动化、命令面板动态快捷键与单工作流导入导出）

坚持 100% 离线、零新增依赖、零遥测、零账号，100% 向下兼容 `v4.x` / `v3.x`。

- **阶段 1 · CLI 与 Local API 安全修复副本**：`fcd preflight` 新增 `--fix-dir <DIR>`，`local-api.ts` 新增 `POST /api/v1/preflight/fix`（鉴权 + 限流 + 拒绝同目录覆盖原文件）。
- **阶段 2 · 命令面板动态快捷键**：`command-registry.ts` 与 `App.tsx` 动态同步 `settings.customShortcuts` 展示生效组合键。
- **阶段 3 · 单条工作流 `.fcd-workflow.json` 导入导出**：`workflow-store.ts` 新增 `exportSingleWorkflow` / `importSingleWorkflow`（强制 `stripSecrets` 与规范化校验）。
- **阶段 4 · 发布同步**：`package.json` 升至 `4.5.0`，文档与单测同步更新。

## v4.4.0 — 2026-12-25（合规规则模板引擎、备份恢复修复与规范包 3.0）

坚持 100% 离线、零新增依赖、零遥测、零账号，100% 向下兼容 `v4.x` / `v3.x`。

- **阶段 1 · 修复备份恢复遗漏 `workflows.json`**：修复 `backup-service.ts` 在 `importBackup` 中未写回 `workflows.json` 的缺陷，确保完整「导出 → 清空 → 恢复」闭环。
- **阶段 2 · Pre-flight 行业合规规则模板引擎**：新增 4 套 100% 离线场景模板（`general` / `legal` / `finance` / `dev-secrets`）与纯字面量自定义敏感词匹配（免疫 ReDoS），可检出模拟 API Key / 私钥头与法务/财务敏感标识。
- **阶段 3 · 全链路接入 & 团队规范包 3.0**：UI、CLI（`--profile` / `--keywords`）、MCP `audit_preflight` 与 Local API `POST /api/v1/preflight` 全部支持规则模板；`bundle-service.ts` 升级至 `schemaVersion: 2` 支持可选携带 `customShortcuts`。
- **阶段 4 · 四语言全量同步与发布对齐**：`zh-CN` / `zh-TW` / `en-US` / `ja-JP`、`package.json`（`4.4.0`）、`README.md`、`release-notes.ts` 与测试同步更新。

## v4.3.0 — 2026-12-25（运行时真实闭环、跨工具送检接力与模块瘦身）

坚持 100% 离线、零新增依赖、零行为回归、100% 兼容 `v4.x` / `v3.x`。

- **阶段 1 · 自定义快捷键全链路生效**：`settings-store.ts` 新增 `customShortcuts` 规范化持久化（重启不丢失）；`shortcuts.ts` 新增 `getEffectiveShortcuts` / `matchesShortcutEvent` / `formatShortcutDisplay`；`App.tsx` 全局 `keydown` 监听与 `HelpModal.tsx` 动态读取生效绑定。
- **阶段 2 · Local API 主进程宿主接线与 SendTo 接力**：`LocalApiManager.start()` 真实注入 `listWorkflows`（`loadWorkflows`）与 `runWorkflow`（`executeWorkflow`）；`send-to.ts` 为 PDF / DOCX / 表格 / 图片 / 文本统一补齐「外发合规体检」接力入口。
- **阶段 3 · `doc-replace.ts` 独立职责入口**：新增 `src/converter/doc-replace.ts` 保持与 `doc-search.ts` 原有替换导出 100% 兼容；`package.json` 升至 `4.3.0`，文档与单测同步更新。

## v4.2.0 — 2026-12-25（桌面端工作台 UI 闭环、本地 API 对齐与四语言收口）

坚持 100% 离线、零新增重型依赖、零遥测、零账号，100% 向下兼容 `v4.x` / `v3.x` 配置。

- **阶段 1 · 团队规范包 UI 闭环**：新增 `bundle-preview` IPC、`bundleImport` 支持 `conflictPolicy`；在设置页 `SystemIntegrationPanel.tsx` 接入导出/导入 `.fcd-bundle.json`、Dry-Run 差异预览与跳过/覆盖/重命名冲突策略。
- **阶段 2 · 自定义快捷键设置面板与持久化**：`AppSettings` 新增 `customShortcuts` 字段；新增 `ShortcutSettingsPanel.tsx`（编辑、实时冲突检测与恢复默认）并挂载至设置页。
- **阶段 3 · Workflow 可视化节点编辑 & Local API 对齐**：`WorkflowPanel.tsx` 支持已保存工作流的节点上移/下移排序与单步启停；`local-api.ts` 新增 `GET /api/v1/workflows`、`POST /api/v1/workflows/:id/run`、`POST /api/v1/preflight`。
- **阶段 4 · 四语言全量收口与发布同步**：补齐 `zh-CN` / `zh-TW` / `en-US` / `ja-JP` 全部新增 key（消除硬编码中文），`package.json` 升至 `4.2.0`，同步 `README.md`、`release-notes.ts` 与测试。

## v4.1.0 — 2026-12-25（合规体检深度增强、Workflow Studio v2 闭环与全链路对齐）

坚持 100% 离线、零外部系统工具依赖、零遥测、零账号，100% 向下兼容 `v4.0.0` / `v3.x` 配置。

- **阶段 1 · Workflow Studio v2 执行引擎闭环**：重构 `src/main/workflow-store.ts` 的 `executeWorkflow`，按 `steps[]` 实际顺序与 `enabled` 状态执行，真正接通 `preflight` 门禁节点（支持 `warn-only` / `block-on-high` 策略），返回逐步摘要 `stepResults[]` 并同步更新 `WorkflowPanel.tsx`。
- **阶段 2 · Pre-flight Audit 2.0**：扩展 `src/converter/preflight-audit.ts` 覆盖 DOCX/XLSX/PPTX/EPUB/PDF 正文敏感词检测、PDF 危险外链协议扫描、PNG/WebP 元数据块检测；新增 JSON 报告导出与「安全修复副本」生成器 `applyPreflightSafeFixes`（绝不覆盖源文件）。
- **阶段 3 · 团队规范包 2.0 与 CLI/MCP 全链路对齐**：`bundle-service.ts` 新增 Dry-Run 差异预览与 `overwrite` / `skip` / `rename` 冲突策略；`fcd` 新增 `preflight`（支持 `--fail-on` 退出码门禁）与 `bundle export|import`；MCP 扩展至 19 个原子工具（`audit_preflight`、`run_workflow`，严格白名单保护）。
- **阶段 4 · CI 对齐与发布收口**：`deploy-pages.yml` 与 `release.yml` 升级 `actions/checkout` / `actions/setup-node` 至 `@v7`；`package.json` 升至 `4.1.0`，文档与测试同步更新。

## v4.0.0 — 2026-12-25（里程碑正式版：本地文档自动化工作台 & 外发合规体检）

坚持 100% 离线、零外部系统工具依赖、零遥测、零账号，100% 平滑兼容 `v3.x` 配置与数据。

- **外发前合规与质量体检中心（Pre-flight Audit）**：新增 `src/converter/preflight-audit.ts` 与 `PreflightView.tsx`，离线扫描敏感信息（手机/身份证/邮箱/银行卡）、PDF 未展平表单与隐藏元数据、JPEG EXIF/GPS 风险及 CSV 公式注入，分级输出报告并支持导出 Markdown / HTML。
- **可视化多节点自动化管道（Workflow Studio v2）**：`workflow-store.ts` 升级至 `schemaVersion: 2`，支持 `steps[]` 多节点自由编排与启停，完全向下兼容 `v3.8` 三段工作流。
- **自定义快捷键与团队规范包**：新增 `src/renderer/utils/shortcuts.ts`（规范化与实时冲突检测）与 `src/main/bundle-service.ts`（`.fcd-bundle.json` 打包导入导出预设 + PDF Recipe + 工作流，强制 `stripSecrets`）。
- **里程碑对齐**：`package.json` 正式升至 `4.0.0`，四语言包、`CHANGELOG.md`、`README.md`、`release-notes.ts`、`website/src/config/site.ts` 与 `mcp-server.ts` 全部同步。

## v3.9.0 — 2026-12-25（Pre-4.0 稳定化、全链路对齐与体验收口版）

- **阶段 1 · CLI 全链路补齐与 `SendToMenu` 联动**：`fcd` 新增 `book`（EPUB 3）、`pdf annotations`、`pdf bates` 与 `workflow list|run`，统一支持 `--json` 与退出码 `0/1/2`；`send-to.ts` 补齐批注提取、贝茨编号与电子书生成器接力项。
- **阶段 2 · `convert-ipc.ts` 模块化拆分**：拆出 `src/main/ipc/media-workflow-ipc.ts`（承载表格工坊、图片批处理、电子书与工作流 IPC），所有 channel 名与行为零变更。
- **阶段 3 · 安全基线审计与跨版本测试解耦**：新增 `tests/v39-phase3-security-audit.test.ts` 复核防硬删除、回环限流、危险协议过滤与 IPC 注册完整性。
- **阶段 4 · 发布准备**：产出 `plan/v4.0-QA手测清单.md`，同步 `package.json`（`3.9.0`）、`CHANGELOG.md`、`README.md`、`release-notes.ts`、`website/src/config/site.ts` 与四套语言包。

## v3.8.0 — 2026-12-25（数字出版、票据/法务精修与跨工具工作流版）

坚持 100% 离线、零外部系统工具依赖、零新增重型依赖，不膨胀主侧边栏顶级导航，四语言包与文档同步对齐。

- **阶段 1 · PDF 批注与超链接提取 / 贝茨编号 / 证件与发票 A4 拼版**：新增 `pdf-annotations.ts`（`pdfjs-dist` `getAnnotations()` 离线提取并过滤 `javascript:` 等危险协议，导出 Markdown / CSV / JSON）、`pdf-bates.ts`（跨多份 PDF 连续递增编号、6 锚点、奇偶页镜像、跳过首页与索引 CSV）与 `pdf-sheet-composer.ts`（身份证 `85.6×54mm` 真实比例拼版与发票 1/2/4/6/9 宫格 A4 拼版）；新增 `AnnotationsPanel` / `BatesPanel` / `SheetComposerPanel`。
- **阶段 2 · 多文档合集 → 电子书生成器（Book Builder）**：新增 `book-builder.ts` 与 `BookBuilderView.tsx`，支持 `.md / .docx / .html / .txt` 自然数字序排章、自定义标题/封面/元数据，生成合法 EPUB 3（`mimetype` 首条 `STORE` 无压缩、`content.opf`、`nav.xhtml`、HTML 安全清洗）或带中文书签的精装 PDF。
- **阶段 3 · 跨阶段工作流（Workflow Chain）**：新增 `workflow-store.ts`（`userData/workflows.json`，纳入 `backup-service.ts` 备份并 `stripSecrets`）与 `WorkflowPanel.tsx`，串联「转换预设 → 可选 PDF Recipe → 可选 SHA-256 存证校验」。
- **阶段 4 · CLI / MCP 扩展与发布同步**：本地 MCP Server 扩展至 17 个原子工具（`extract_pdf_annotations` / `apply_bates_numbering`，严格白名单）；`package.json` 升至 `3.8.0`，四套语言包、`CHANGELOG.md`、`README.md`、`release-notes.ts` 与 `website/src/config/site.ts` 同步更新。

## v3.7.0 — 2026-12-25（工作流接力、书籍/归档精修与全量备份加固版）

坚持 100% 离线、零外部系统工具依赖、零新增重型依赖（复用 `pdf-lib` / `crypto` / `fs` / `jszip` 等），不膨胀主侧边栏顶级导航，四语言包、离线手册与官网同步对齐。

- **阶段 1 · PDF 双页对开切分与小册子拼版**：新增 `src/converter/pdf-booklet.ts`，支持横向 / 纵向对开切分（中缝比例 0.35~0.65，默认 0.5）、LTR / RTL 阅读顺序、跳过封面 / 尾页整页保留；骑马钉小册子按 4 的倍数补齐页并生成正确双面装订页序（A4 / Letter 横向，左 / 右装订）；自动归一化 90°/180°/270° 旋转页与 CropBox。新增「PDF 工具箱 → 对开切分 / 小册子」面板（`BookletPanel.tsx`）、`pdf-split-spread` / `pdf-booklet` IPC 与命令面板直达；同步修复 `src/renderer/styles/` 中 `maxWidth: 94vw` 拼写错误，`vite build` 零 CSS 警告。
- **阶段 2 · SHA-256 查重存证与安全批量重命名**：新增 `src/converter/file-dedupe.ts`，先按文件大小分桶再流式 `crypto.createHash('sha256')` 计算，分组统计可回收空间并导出 `sha256sum` 兼容清单与 CSV；默认不自动勾选任何文件，删除仅由用户显式勾选后经 `shell.trashItem` 移入回收站（模块内无任何硬删除 API，严格校验根目录边界、符号链接、非文件与白名单）；新增 `src/converter/batch-rename.ts`，规则顺序为查找替换（含正则 ReDoS 守卫）/ 前缀后缀 / 大小写 / 占位符，Dry-Run 预检非法字符、空名、超长、重名与目标冲突，执行阶段以 `.fcd-rename-tmp-<uuid>` 两阶段临时名中转防止 `A↔B` 覆盖并支持最近一次映射一键撤销；新增「文档工具 → 文件整理」面板（`FileOrganizeView.tsx`）与对应 IPC。
- **阶段 3 · 跨工具「继续处理 ▾」工作流接力**：新增 `src/renderer/utils/send-to.ts` 与 `SendToMenu.tsx`，在转换结果、批量结果、PDF / 文档工具输出栏、历史记录与任务中心按扩展名推荐后续工具（压缩、水印、页面整理、表单、视觉对比左右、小册子、OCR、全文检索、表格工坊、模板批量生成、图片批量处理、图片转 PDF、内嵌素材提取、字数统计、Diff、长文拆分、格式转换），点击后跳转目标面板并一次性预填路径（视觉对比区分左右栏）。
- **阶段 4 · 备份 v3 + 插件健康诊断 + 本地 API 扩展 + MCP schema 拆分 + 发布同步**：配置备份 `BACKUP_SCHEMA_VERSION` 升至 `3`，新增导出与恢复 `projects.json` 与 `plugin-configs.json`，全部 JSON 继续强制 `stripSecrets` 且向下兼容 `schemaVersion: 2` 备份包；`plugin-loader.ts` 记录每个插件 `PluginHealthStats`（调用、成功、失败、总耗时、平均耗时、最近错误与时间），设置页插件卡片以紧凑角标展示；本地回环 API 保持仅绑定 `127.0.0.1` + `timingSafeEqual` Bearer Token 校验，新增 `GET /api/v1/presets`、`POST /api/v1/projects/:id/run`、`POST /api/v1/pdf/merge` 与 60 req/min 滑动窗口限流（超限 HTTP 429，`/api/v1/health` 不计入且豁免）；`MCP_TOOLS` 静态 schema 拆至 `src/main/mcp-tools-schema.ts`（15 个原子工具名与参数零变更），MCP 默认版本升至 `3.7.0`；`package.json` 升至 `3.7.0`，`README.md`、`CHANGELOG.md`、`website/src/config/site.ts`、四语言 i18n 与内置离线手册同步更新，新增 `tests/v37-phase4-backup-api-release.test.ts`。

## v3.6.0 — 2026-12-25（PDF 表单与视觉比对、离线表格工坊与媒体精修版）

坚持 100% 离线、零外部系统工具依赖、零新增重型依赖（复用 `pdf-lib` / `pdfjs-dist` / `@napi-rs/canvas` / `xlsx` / `jszip` / `chardet` / `iconv-lite`），不膨胀主侧边栏顶级导航，四语言包、离线手册与官网同步对齐。

- **阶段 1 · PDF 表单（AcroForm）全能工具 + PDF 逐页视觉对比**：新增 `pdf-form.ts`（读取/填写/Flatten 展平防篡改、检测 XFA 表单友好提示、XLSX/CSV/JSON 批量填表与安全文件名/ZIP 打包、多份 PDF 表单汇总导出 CSV/XLSX/JSON 含公式注入防护）与 `pdf-visual-diff.ts`（`pdfjs-dist` + `@napi-rs/canvas` 逐页像素级视觉比对、容差过滤抗锯齿、尺寸变更与新增页标注、红蓝差异高亮预览与差异报告 PDF 导出）；新增 `FormPanel` / `VisualDiffPanel` 并接入命令面板。
- **阶段 2 · 离线表格数据工坊（Excel / CSV / TSV / JSON）**：新增 `table-workbench.ts` 与 `TableWorkbenchView.tsx`，支持多表纵向合并（列头并集对齐 + `_source_file`）与多 Sheet 合并、按列值（上限 500 文件防爆炸 + 路径安全清洗）或按固定行数拆分（可选 ZIP）、按列组合去重（保留首次/末次）、去空行/首尾空白、列筛选重排、防 CSV 公式注入转义与 UTF-8 BOM 编码统一。
- **阶段 3 · 批量图片精修与隐私去 EXIF + 文档工具左侧分组导航**：新增 `image-batch.ts` 与 `ImageBatchView.tsx`，支持批量等比缩放、调质压缩、文字水印与重编码彻底剥离 EXIF/GPS 隐私元数据（绝不覆盖原图，输出体积节省统计）；`DocToolsView.tsx` 升级为「文本与对比 / 数据与模板 / 媒体与识别」3 组左侧导航，彻底消除顶部标签拥挤。
- **阶段 4 · CLI / MCP 扩展 + `global.css` 模块化**：`fcd` 新增 `pdf form inspect|extract`、`pdf visual-diff`、`table merge|split|clean`；本地 MCP Server 扩展至 15 个原子工具（`inspect_pdf_form` / `extract_pdf_forms_to_table` / `merge_tables`，严格白名单且默认关闭）；`global.css` 按声明顺序拆分为 `base.css` / `layout.css` / `components.css` / `tools.css` / `modals.css`。

## v3.5.0 — 2026-12-24（批量文档生成、PDF 排版精修与跨格式检索版）

坚持 100% 离线、零外部系统工具依赖、零新增重型依赖（复用 `pdf-lib` / `pdfjs-dist` / `xlsx` / `jszip` / `markdown-it` / `yaml` / `diff`），不膨胀侧边栏顶级导航，四语言包、离线手册与官网同步对齐。

- **阶段 1 · PDF 书签引擎 + 页面尺寸统一与裁边**：新增 `pdf-bookmarks.ts`（`/Outlines` 低层构造、UTF-16BE BOM 中文书签、1~3 级嵌套、页码 `1..pageCount` 校验、Markdown 目录互导）与 `pdf-page-box.ts`（A4/Letter/A3/B5 等比居中缩放、宽页自动横放、mm/% 四边 `CropBox` 裁切、奇偶页与页码范围、剩余尺寸 ≥ 20pt 校验）；`mergePdfs` 支持 `autoBookmarks` 自动按文件名生成一级书签；`PdfPipelineRecipe` 接入 `normalize-page-size`；新增「书签编辑」「页面尺寸」面板与命令面板直达。
- **阶段 2 · 离线模板批量生成（Mail Merge）**：新增 `mail-merge.ts` 与 `docx-runs.ts`，仅支持 `{{field}}` 与 `{{field | default:"..."}}` 纯变量替换，禁止表达式求值；DOCX 跨 `<w:t>` run 合并定位并写回首个 run 保留样式；MD/HTML/PDF 输出强制实体转义；XLSX/CSV/JSON 数据源、行范围、缺失字段报告、任意行实时预览、文件名模板清洗 + `assertInsideDir` 防路径穿越、同名递增、可选 ZIP 打包、进度回调与取消；新增「模板批量生成」标签页。
- **阶段 3 · 跨格式离线全文检索与安全批量替换**：新增 `doc-search.ts` 与 `DocSearchView.tsx`，扫描 PDF/DOCX/XLSX/PPTX/EPUB/MD/HTML/TXT/CSV/JSON/YAML 并定位上下文（页码/单元格/段落/行号），支持关键词、正则、忽略大小写、全词、扩展名过滤与导出 CSV/MD；正则限制 256 字符并拦截嵌套量词；批量替换先 Dry-Run 行级 Diff 预览，仅输出至独立副本目录并拒绝与源目录相同或嵌套，源文件永不修改。
- **阶段 4 · CLI / MCP 扩展 + App.tsx 轻量瘦身 + i18n 守卫**：`fcd` 新增 `mail-merge`、`search`、`pdf normalize` 与 `pdf merge --auto-bookmarks`；本地 MCP Server 扩展至 12 个原子工具（`search_documents` / `mail_merge`，严格复用 `allowedDirs` 白名单且默认关闭）；`App.tsx` 拆出 `AppModals.tsx` 与 `MainContent.tsx`（纯结构拆分，行为不变）；新增 `tests/i18n-parity.test.ts` 校验四语言 Key 集合、非空与 `{param}` 占位符全量一致。
- **兼容性与文档**：侧边栏顶级导航保持不变；`package.json` 升至 `3.5.0`，`CHANGELOG.md`、`README.md`、`website/src/config/site.ts`、四语言 i18n 与内置离线手册同步更新。

## v3.4.0 — 2026-12-24（生产力深度增强与全链路对齐版）

坚持 100% 离线、零外部系统工具依赖、零新增重型依赖（复用 `pdfjs-dist` / `@napi-rs/canvas` / `tesseract.js` / `pdf-lib` / `jszip` / `yaml` 与策略注册表），不膨胀侧边栏顶级导航，四套语言包与离线手册同步对齐。

- **阶段 1 · CLI / 本地回环 API / MCP 全链路对齐 + 剪贴板即贴即转**：`fcd` 与本地回环 API 移除硬编码格式表，改为动态复用 `getOutputFormats()` 覆盖全部 19 种输出目标（28 种输入）；`fcd` 新增 `formats`、`stats`、`diff`、`project list/run [--force]` 与 `pdf merge|split|compress|watermark`；MCP 由 7 个扩展至 10 个原子工具（新增 `merge_pdfs`、`compress_pdf`、`run_project`，`run_project` 对项目 `sources`、扫描展开路径与 `outputDir` 逐一白名单校验）；转换页 / 命令面板支持 `Ctrl/Cmd + V` 主动粘贴剪贴板截图或文本（自动嗅探 JSON/YAML/XML/HTML/TSV/CSV/MD/TXT），落盘至 `os.tmpdir()/fcd-clipboard-<pid>/` 并在 `before-quit` 彻底清理，禁止后台轮询。
- **阶段 2 · PDF 工具箱批量模式 + 可编排流水线 Recipe**：水印 / 压缩 / 加页码 / 加密 / 元数据清空 5 个高频面板支持多选批量输出与失败隔离（`{ succeeded, failed }`，命名模板碰撞递增）；流水线升级为可勾选、上下排序、保存/载入/删除的 `PdfPipelineRecipe`（`userData/pdf-recipes.json` 纳入配置备份恢复，序列化强制 `stripSecrets` 剥离任何密码字段，加密步骤执行时临时输入），并接入命令面板搜索直达。
- **阶段 3 · 离线 OCR 2.0**：新增 `src/converter/pdf-ocr.ts`，扫描件 PDF 逐页渲染（pdfjs + @napi-rs/canvas）与单 Worker 复用识别，逐页释放 Canvas 缓冲，默认单次上限 200 页；支持页码范围、渲染倍率、逐页进度与中途取消；可导出可检索双层 PDF（`pdf-lib` 低层 API 注入 `3 Tr` 不可见文本层 + `ToUnicode` CMap + `STSong-Light` / `UniGB-UCS2-H`，附标准字体提示）与 MD / DOCX / TXT；`ocr-service.ts` 扩展多图批量 OCR（合并单文档 / 逐图输出、进度、取消保留已完成结果）。
- **阶段 4 · 插件一键导入 + configSchema 动态表单 + 文档内嵌图片一键提取**：设置页支持从 `.zip` 或目录一键导入插件（复用 `isSafeZipEntry` 防 Zip Slip、条目/体积上限、拒绝符号链接，导入后强制默认禁用）；`plugin.json` 支持 `configSchema`（`string` / `number` / `boolean` / `select`）自动渲染配置表单，值持久化在 `userData/plugin-configs.json` 并注入 `ctx.config`，同步升级 `zh-conv`（方向）与 `image-size-guard`（阈值）范例；新增 `src/converter/asset-extractor.ts`，从 DOCX / PPTX / EPUB / PDF 提取内嵌图片（SHA-256 去重、文件名安全清洗、文件夹或 `.zip` 输出），在「文档工具」以轻量标签页与命令面板提供入口。
- **兼容性与文档**：侧边栏顶级导航保持不变；`package.json` 升至 `3.4.0`，`CHANGELOG.md`、`README.md`、`website/src/config/site.ts`、四语言 i18n、内置离线手册与插件开发指引同步更新。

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
