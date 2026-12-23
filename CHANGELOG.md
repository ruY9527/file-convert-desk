# 更新日志

本文件按版本记录「文件转换助手」的演进摘要；版本亮点亦可在应用内「帮助 → 查看更新日志」离线查看。所有核心转换 100% 离线运行，零遥测、零账号。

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
