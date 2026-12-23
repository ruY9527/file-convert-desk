# 文件转换助手（file-convert-desk）GitHub Pages 官网设计规划与实现方案

- **规划日期**：2026-12-23
- **部署目标**：GitHub Pages（`https://<username>.github.io/<repo>/`，同时预留自定义域名 `CNAME` 支持）
- **目录位置**：仓库根目录新建独立子工程 `website/`（**不影响桌面应用主工程的打包体积与构建流程**）
- **技术栈**：`Vite` + `React` + `TypeScript` + 现代原生 CSS（设计令牌 + 响应式网格 + 纯 CSS 微交互），与主工程同源、零额外重型动画/3D 库，保证首屏秒开。

---

## 一、视觉美学与设计系统

### 1.1 整体气质定位
对标 **Linear / Raycast / Arc / Obsidian** 的现代桌面效率工具官网：**克制、通透、高对比、科技感强但不廉价**。

### 1.2 色彩与主题（支持暗/亮一键切换，默认暗色）
- **深空暗色（默认）**：
  - 主背景：`#09090b`（叠加极淡的顶部紫蓝径向光晕 `rgba(99, 102, 241, 0.14)`）
  - 卡片底色：`rgba(255, 255, 255, 0.03)`（玻璃质感 + `1px solid rgba(255, 255, 255, 0.08)`）
  - 主文本：`#fafafa` / 次文本：`#a1a1aa` / 弱文本：`#71717a`
- **纸感亮色**：
  - 主背景：`#fafafa` / 卡片底色：`#ffffff` / 边框：`#e4e4e7`
  - 主文本：`#09090b` / 次文本：`#52525b`
- **品牌点缀色**（沿用桌面端紫蓝基因并升级质感）：
  - 主色靛蓝 `#6366f1` → 紫罗兰 `#8b5cf6`，仅用于主 CTA、关键词渐变、微光边缘和选中态；**严禁大面积铺满廉价紫蓝渐变**。
  - 辅助状态色：翡翠绿 `#10b981`（离线安全/成功）、天蓝 `#38bdf8`（格式徽章）。

### 1.3 排版与图标
- 字体：优先本地无衬线 `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif` + 等宽 `ui-monospace, "JetBrains Mono", Menlo, monospace`（不强依赖外网 Google Fonts，确保国内打开秒渲染）。
- 图标：内联轻量 SVG 或 `lucide-react`（极小按需引入），风格统一为 `1.5px` 描边。

### 1.4 丝滑克制的动效（全部尊重 `prefers-reduced-motion`）
1. **Spotlight 卡片边框**：监听卡片鼠标坐标更新 CSS 变量 `--mx` / `--my`，渲染极柔和的径向高光边框（纯 CSS 合成层，不触发重排）。
2. **Scroll Reveal 渐入**：使用 `IntersectionObserver` 触发 `opacity: 0 → 1`、`translateY(16px → 0)`，一次性触发不反复抖动。
3. **Hero 应用窗口微透视**：静态柔和投影 + 极克制的悬停光晕，**禁止**大幅度晃动动画。

---

## 二、页面信息架构与模块设计

### 1. 顶部毛玻璃导航栏（Sticky Glass Header）
- 左侧：品牌 Logo（简洁 SVG 图标）+ **文件转换助手**
- 中间锚点：`功能亮点` · `格式矩阵` · `PDF 工具箱` · `隐私对比` · `下载`
- 右侧：主题切换（浅/深）、语言切换（简中 / English）、GitHub 链接图标、主按钮 `免费下载`
- 滚动超过 24px 时自动增加半透明背景与底部 1px 分隔线，防止文字重叠。

### 2. Hero 首屏（一眼看出价值）
- **顶部版本胶囊**：如 `v2.5 · 完全离线 · MIT 开源`（点击跳转下载区）
- **主标题（大字号、紧字距）**：
  - `文档格式互转，本就该如此简单`
  - 关键词 `如此简单` 使用精致紫蓝渐变文字。
- **副标题**：`支持 PDF、Word、Markdown、Excel、PPT、EPUB 与离线 OCR。零外部依赖、双击即用，你的文件永远只留在自己的电脑上。`
- **智能 OS 下载按钮组**：
  - 自动检测 `navigator.userAgentData` / `navigator.userAgent`，动态显示主按钮：
    - macOS：`下载 macOS 版 (.dmg)`
    - Windows：`下载 Windows 版 (.exe)`
    - Linux：`下载 Linux 版 (.AppImage)`
  - 副按钮：`查看全部版本` + `GitHub 源码`
- **交互式桌面应用 Mockup（核心吸睛点）**：
  - 用纯 HTML/CSS 构建真实比例的 App Shell 桌面窗口预览（含红黄绿窗口控制点、左侧固定侧边栏、右侧工作区）；
  - 用户**可以直接点击 Mockup 里的标签**（`格式转换` / `PDF 工具箱` / `浅色·深色`）真实体验界面风格，不需要加载大体积 GIF 或视频！

### 3. 核心信任条（Trust Bar）
横向 5 个极简指标：`100% 离线运行` · `零外部依赖` · `13+ 主流格式` · `独立进程不卡顿` · `开源免费 (MIT)`

### 4. Bento Grid 核心功能亮点（错落不对称网格）
共 6 张精致卡片，主次分明：
1. **大卡（跨 2 列）— 全格式离线转换矩阵**：展示 `PDF / DOCX / MD / HTML / TXT / RTF / XLSX / CSV / PPTX / EPUB / PNG·JPG·WebP` 流转示意图。
2. **中卡 — 专业 PDF 工具箱**：合并、按页码/书签拆分、缩略图整理、压缩瘦身、加密/去密码、中文水印、N-up 拼版、页码叠加。
3. **中卡 — 离线 OCR 文字识别**：基于 Tesseract.js (WASM)，语言包按需缓存，断网也能把扫描件/图片转为可编辑 Word/MD。
4. **中卡 — 富媒体 Markdown 渲染**：离线内嵌 KaTeX 数学公式、代码语法高亮、Mermaid 矢量流程图，导出 HTML/PDF 断网一样漂亮。
5. **中卡 — 签名、打码与隐私脱敏**：手写签名/印章叠加、物理光栅化真打码（不可提取原文）、正则一键脱敏手机号/身份证。
6. **大卡（跨 2 列）— 专业效率工作流**：批量队列（UtilityProcess 隔离）、命名模板、热文件夹自动转换、转换预设、CLI 命令行、可选自带 Key / 本地 Ollama AI 排版。

### 5. 交互式格式支持矩阵（Interactive Matrix）
- 顶部提供源格式筛选胶囊：`全部` / `PDF` / `Word` / `Markdown` / `表格 (XLSX/CSV)` / `PPTX` / `EPUB` / `图片`。
- 点击任意源格式后，动态高亮对应的可导出目标格式卡片，并显示简洁的能力备注（如“保留标题与表格”、“提取文本与备注”、“支持 OCR”）。
- 底部明确注明真实边界（例如旧版 `.doc` 请先另存为 `.docx`），建立专业可信度。

### 6. 三步工作流（How It Works）
简洁横向 3 步卡片：`01 拖入文件或整个文件夹` → `02 选择目标格式或预设` → `03 一键转换 · 预览 · 签名`。

### 7. 为什么选择我们（vs 在线转换网站）
清晰的两列对比卡片：
- **传统在线转换网站**：文件上传第三方服务器 · 限制文件大小/次数 · 排队与广告 · 强制付费去水印 · 断网不可用
- **文件转换助手（本地桌面）**：数据 100% 留在本机 · 无大小与次数限制 · 零广告零遥测 · 完全免费开源 · 离线随时可用

### 8. 下载中心（联动 GitHub Releases API）
- 运行时请求 `https://api.github.com/repos/<owner>/<repo>/releases/latest`（将 `<owner>/<repo>` 提取为 `website/src/config/site.ts` 集中配置）：
  - 自动匹配并填入最新版本号、发布时间、更新日志摘要（简洁渲染）以及 macOS / Windows / Linux 对应资产的真实下载链接与大小；
  - **优雅降级**：若 API 请求失败/限流或尚未发布 Release，自动展示默认仓库 Releases 链接与“查看最新发行版”按钮，**绝不白屏或报错**。
- 附带 `SHA-256 校验说明` 与 `平台支持提示`（Windows 10/11、macOS 12+ Apple Silicon & Intel、Linux）。

### 9. 简洁页脚（Footer）
- 左侧：Logo + 一句话简介 + MIT License
- 右侧 3 列链接：`产品`（下载、更新日志、功能）、`资源`（使用指南、格式矩阵、常见问题）、`社区`（GitHub、提交 Issue、贡献代码）

---

## 三、目录结构规划

```text
website/
├── index.html                  # SEO Meta / OG / SVG Favicon / 主题防闪脚本
├── package.json                # 独立依赖（react / react-dom / vite / typescript / @vitejs/plugin-react）
├── tsconfig.json
├── vite.config.ts              # base: './' 支持 GitHub Pages 子路径
├── public/
│   ├── favicon.svg
│   └── og-cover.svg            # 社交分享预览图
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── config/
    │   └── site.ts             # 集中配置仓库 owner/repo、链接、支持矩阵数据、双语文案
    ├── styles/
    │   ├── tokens.css          # 暗/亮双主题设计令牌
    │   └── website.css         # 全局布局、Bento、Mockup、微交互动效
    ├── hooks/
    │   ├── useLatestRelease.ts # 联动 GitHub Releases API（含缓存与优雅降级）
    │   ├── useReveal.ts        # IntersectionObserver 滚动渐入
    │   └── usePlatform.ts      # 自动检测用户 OS（macOS/Windows/Linux）
    └── components/
        ├── Navbar.tsx
        ├── Hero.tsx
        ├── AppMockup.tsx       # 可交互的桌面端应用仿真窗口
        ├── TrustBar.tsx
        ├── BentoFeatures.tsx
        ├── FormatMatrix.tsx    # 交互式格式支持矩阵
        ├── WorkflowSteps.tsx
        ├── PrivacyCompare.tsx
        ├── DownloadSection.tsx
        └── Footer.tsx
```

---

## 四、GitHub Pages 自动部署方案

新增 `.github/workflows/deploy-pages.yml`：
```yaml
name: Deploy Website to GitHub Pages

on:
  push:
    branches: [main]
    paths:
      - 'website/**'
      - '.github/workflows/deploy-pages.yml'
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: website
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
          cache-dependency-path: website/package-lock.json
      - run: npm ci
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: website/dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

**仓库启用步骤（仅需操作一次）**：
1. 打开 GitHub 仓库 → `Settings` → `Pages`；
2. `Source` 选择 **`GitHub Actions`**；
3. 推送 `main` 后等待 workflow 完成即可访问 `https://<username>.github.io/<repo>/`。

---

## 五、SEO、无障碍与性能指标

- **SEO**：完整 `<title>`、`description`、Open Graph、Twitter Card、`<html lang="zh-CN">`、语义化标签（`<header>`/`<main>`/`<section>`/`<footer>`）。
- **无障碍**：所有按钮/切换开关含 `aria-label`、键盘可操作、主题对比度满足 WCAG AA、`prefers-reduced-motion` 自动关闭位移动效。
- **响应式**：完美适配桌面大屏（1440px+）、笔记本（1080~1280px）、平板（768px）与手机竖屏（375px），无横向滚动条溢出。
- **性能**：零重型第三方图片/视频/3D 库，构建产物轻量，首屏可交互时间极短。

---

## 六、验收标准

- [ ] `website/` 独立执行 `npm install && npm run build` 零报错通过，且不影响主仓库桌面端构建与测试。
- [ ] `base: './'` 下本地 `npm run preview` 与 GitHub Pages 子路径部署均无资源 404。
- [ ] 暗色/亮色主题与简中/英文切换即时生效、无闪烁，全部卡片与 Mockup 对比度清晰。
- [ ] Hero 区域的交互式 `AppMockup` 可点击切换标签与主题，流畅无抖动。
- [ ] 交互式格式矩阵点击源格式可准确联动高亮目标格式并展示能力说明。
- [ ] GitHub Releases 联动在 API 正常时显示最新资产下载链接，在失败/限流时优雅降级不白屏。
- [ ] 桌面端与移动端（375px）均无布局溢出与横向滚动条。
