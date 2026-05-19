# 文件转换助手

一款跨平台桌面应用，支持 PDF、DOC/DOCX、Markdown、HTML、TXT 等常见文档格式之间的相互转换。

## 功能特性

- 支持多种格式互转：PDF ↔ DOCX ↔ Markdown ↔ HTML ↔ TXT
- 拖拽导入文件
- 批量转换
- 零外部依赖，所有转换引擎内嵌
- 简洁直观的用户界面

## 安装

```bash
# 安装依赖
npm install

# 创建测试文件
npm run create:test-files

# 下载示例测试文件（可选）
npm run download:test-files
```

## 开发

```bash
# 启动开发服务器
npm run dev
```

## 测试

```bash
# 运行所有测试
npm test

# 运行测试并生成覆盖率报告
npm run test:coverage

# 监视模式运行测试
npm run test:watch
```

## 构建

```bash
# 构建所有平台
npm run electron:build

# 构建 macOS
npm run electron:build:mac

# 构建 Windows
npm run electron:build:win

# 构建 Linux
npm run electron:build:linux
```

## 项目结构

```
file-convert-desk/
├── src/
│   ├── main/           # Electron 主进程
│   ├── renderer/       # React 前端
│   ├── converter/      # 文件转换引擎
│   ├── types/          # TypeScript 类型定义
│   └── utils/          # 工具函数
├── tests/              # 测试文件
│   ├── fixtures/       # 测试用例文件
│   └── output/         # 测试输出目录
├── scripts/            # 脚本工具
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## 支持的转换

| 源格式 | 目标格式 | 说明 |
|--------|----------|------|
| PDF | DOCX | 提取文本并生成 Word 文档 |
| PDF | Markdown | 提取文本并转换为 Markdown |
| PDF | HTML | 提取文本并生成网页 |
| PDF | TXT | 提取纯文本 |
| DOCX | PDF | 通过 HTML 渲染生成 PDF |
| DOCX | Markdown | 通过 HTML 中间格式转换 |
| DOCX | HTML | 使用 mammoth.js 转换 |
| DOCX | TXT | 提取纯文本 |
| Markdown | PDF | 通过 HTML 渲染生成 PDF |
| Markdown | DOCX | 解析 Markdown 并生成 Word |
| Markdown | HTML | 使用 markdown-it 渲染 |
| Markdown | TXT | 移除 Markdown 格式 |
| HTML | PDF | 使用 Chromium 渲染 |
| HTML | DOCX | 通过 mammoth.js 转换 |
| HTML | Markdown | 使用 turndown 转换 |
| HTML | TXT | 移除 HTML 标签 |
| TXT | PDF | 通过 HTML 渲染生成 |
| TXT | DOCX | 生成简单 Word 文档 |
| TXT | Markdown | 智能识别结构并添加格式 |
| TXT | HTML | 生成简单网页 |

## 技术栈

- Electron - 桌面应用框架
- React - 前端 UI 库
- TypeScript - 类型安全
- Vite - 构建工具
- pdfjs-dist - PDF 解析
- mammoth.js - DOCX 处理
- markdown-it - Markdown 解析
- turndown - HTML 转 Markdown
- docx - DOCX 生成
- Ant Design - UI 组件库

## 许可证

MIT
