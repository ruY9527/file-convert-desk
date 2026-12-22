# 文件转换助手

一款跨平台桌面应用，支持 PDF、DOCX、Markdown、HTML、TXT 等常见文档格式之间的相互转换。完全离线运行，无需网络。旧版二进制 `.doc` 暂不支持，请先另存为 `.docx`。

## 功能特性

- **格式互转**：PDF / DOCX / Markdown / HTML / TXT 任意格式之间相互转换
- **批量转换**：支持同时选择多个文件进行批量转换，单个文件失败不影响其他文件
- **逐文件配置**：每个文件可独立选择目标格式和保存路径
- **扫描件 PDF 支持**：自动识别扫描件 PDF，以图片方式嵌入目标文档
- **乱码自动修复**：检测 PDF 字体编码问题，自动回退为图片模式
- **拖拽导入**：支持拖拽文件到窗口快速添加
- **文件夹选择**：支持自定义默认保存路径，也可为每个文件单独指定
- **完全离线**：所有转换引擎内嵌，无需网络连接
- **跨平台**：支持 macOS 和 Windows

## 安装

```bash
# 安装依赖
npm install
```

## 开发

```bash
# 启动开发服务器（同时启动 Electron 主进程和前端热更新）
npm run dev
```

## 构建

```bash
# 构建 macOS 安装包（dmg + zip）
npm run electron:build:mac

# 构建 Windows 安装包（nsis + zip）
npm run electron:build:win

# 构建所有平台
npm run electron:build
```

构建产物输出到 `release/` 目录。

## 支持的转换

| 源格式 | 目标格式 | 说明 |
|--------|----------|------|
| PDF | DOCX/MD/HTML/TXT | 文本提取；扫描件自动渲染为图片嵌入 |
| DOCX | PDF/MD/HTML/TXT | 通过 mammoth.js 解析，保留格式结构 |
| Markdown | PDF/DOCX/HTML/TXT | 使用 markdown-it 解析，支持标题/列表/代码块/粗体/斜体 |
| HTML | PDF/DOCX/MD/TXT | 使用 turndown 转 Markdown，docx 包生成 Word |
| TXT | PDF/DOCX/MD/HTML | 智能识别段落结构 |

## 技术栈

- **Electron** - 桌面应用框架
- **React 18** + **TypeScript** - 前端
- **Vite** - 构建工具
- **pdfjs-dist** - PDF 解析
- **mammoth.js** - DOCX 解析
- **markdown-it** - Markdown 解析
- **turndown** - HTML 转 Markdown
- **docx** - DOCX 生成
- **@napi-rs/canvas** - Node.js 端 PDF 页面渲染（扫描件处理）

## 项目结构

```
file-convert-desk/
├── src/
│   ├── main/              # Electron 主进程
│   ├── renderer/          # React 前端
│   │   ├── components/    # UI 组件
│   │   └── public/        # 静态资源（pdf.worker.min.js）
│   ├── converter/         # 文件转换引擎（Electron 端）
│   └── types/             # TypeScript 类型定义
├── release/               # 构建产物
└── package.json
```

## 许可证

MIT
