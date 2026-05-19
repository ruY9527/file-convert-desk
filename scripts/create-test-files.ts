import * as fs from 'fs';
import * as path from 'path';

const fixturesDir = path.join(__dirname, '..', 'tests', 'fixtures');

const testMarkdown = `# 文件转换助手测试文档

## 简介

这是一个用于测试文件转换功能的 Markdown 文档。

## 功能特性

### 支持的格式

- PDF 文件
- Word 文档
- Markdown 文档
- HTML 网页
- 纯文本

### 转换示例

**粗体文本** 和 *斜体文本*

## 代码示例

\`\`\`javascript
function hello(name) {
  return \`Hello, \${name}!\`;
}

console.log(hello('World'));
\`\`\`

## 表格示例

| 格式 | 扩展名 | 说明 |
|------|--------|------|
| PDF | .pdf | 便携式文档格式 |
| Word | .docx | Microsoft Word 文档 |
| Markdown | .md | 轻量级标记语言 |

## 链接

访问 [GitHub](https://github.com) 了解更多信息。

## 图片

![示例图片](https://via.placeholder.com/150)

---

*文档创建于 2024 年*
`;

const testHTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>文件转换助手测试页面</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; }
    h1 { color: #333; }
    h2 { color: #666; border-bottom: 1px solid #eee; padding-bottom: 10px; }
    code { background: #f4f4f4; padding: 2px 6px; border-radius: 3px; }
    .highlight { background: #fff3cd; padding: 10px; border-radius: 5px; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
    th { background-color: #f2f2f2; }
  </style>
</head>
<body>
  <h1>文件转换助手</h1>
  <p>这是一个用于测试 HTML 到其他格式转换的示例页面。</p>

  <h2>功能介绍</h2>
  <p>文件转换助手支持以下格式之间的相互转换：</p>
  <ul>
    <li><strong>PDF</strong> - 便携式文档格式</li>
    <li><strong>Word</strong> - Microsoft Word 文档</li>
    <li><strong>Markdown</strong> - 轻量级标记语言</li>
    <li><strong>HTML</strong> - 网页格式</li>
    <li><strong>纯文本</strong> - 无格式文本</li>
  </ul>

  <h2>技术栈</h2>
  <div class="highlight">
    <p>使用 <code>Electron</code> + <code>React</code> 构建的桌面应用程序。</p>
  </div>

  <h2>转换示例</h2>
  <table>
    <thead>
      <tr>
        <th>源格式</th>
        <th>目标格式</th>
        <th>说明</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>PDF</td>
        <td>DOCX</td>
        <td>将 PDF 转换为可编辑的 Word 文档</td>
      </tr>
      <tr>
        <td>Markdown</td>
        <td>HTML</td>
        <td>将 Markdown 转换为网页</td>
      </tr>
      <tr>
        <td>HTML</td>
        <td>PDF</td>
        <td>将网页转换为 PDF 文件</td>
      </tr>
    </tbody>
  </table>

  <h2>代码示例</h2>
  <pre><code>const converter = new FileConverter();
const result = await converter.convert('input.pdf', { targetFormat: 'docx' });
console.log('转换完成:', result.outputPath);</code></pre>

  <p>更多信息请访问 <a href="https://github.com">GitHub</a>。</p>
</body>
</html>`;

const testText = `测试标题

这是一个用于测试纯文本到其他格式转换的示例文档。

功能介绍

文件转换助手是一款跨平台桌面应用，核心功能是实现 PDF、DOC/DOCX、Markdown 等常见文档格式之间的相互转换。

目标用户

完全不懂技术的普通人 - 学生、办公人员、写作者。他们不知道什么是命令行、什么是 PATH 环境变量、什么是包管理器。

核心设计原则

1. 开箱即用 - 下载安装包 → 双击安装 → 立即使用，中间不出现任何"请先安装 XXX"的提示
2. 零外部依赖 - 不依赖 Pandoc、LibreOffice、Java、Python、Node.js 等任何运行时或系统工具
3. 所有引擎内嵌 - 转换引擎全部以 npm 包 / WASM 模块的形式打包进应用内部
4. 语言直觉化 - 界面不出现任何技术术语，所有按钮和提示用日常用语表达

支持的文件格式

输入格式:
- PDF (.pdf) - 便携式文档格式
- Word (.doc, .docx) - Microsoft Word 文档
- Markdown (.md) - 轻量级标记语言
- HTML (.html, .htm) - 网页格式
- 纯文本 (.txt) - 无格式文本

输出格式:
- PDF (.pdf) - 生成标准 PDF
- Word (.docx) - 生成 Word 文档
- Markdown (.md) - 生成 Markdown
- HTML (.html) - 生成网页
- 纯文本 (.txt) - 生成纯文本

技术架构

推荐技术栈: Electron + React

为什么选 Electron:
1. Chromium 内置 - HTML→PDF 转换零成本，不需要外部工具
2. Node.js 运行时 - 所有 npm 转换库直接运行，无需额外安装
3. 跨平台 - 一套代码打包 macOS / Windows / Linux
4. 生态成熟 - 文档转换相关 npm 包最丰富
5. 用户无需安装任何东西 - 打包后的 .dmg / .exe / .AppImage 双击即用

用户使用场景示例

场景 1: 学生 - 把论文 PDF 转成 Word 编辑
1. 打开应用
2. 把导师发来的 PDF 论文拖进去
3. 选择"Word 文档"（应用自动推荐）
4. 点击"开始转换"
5. 3 秒后点击"打开文件"，直接在 Word 中编辑

场景 2: 写作者 - 把 Markdown 博客转成 PDF 发布
1. 打开应用
2. 选择写好的 .md 文件
3. 选择"PDF 文件"
4. 点击"开始转换"
5. 得到排版精美的 PDF

---

文档版本: 1.0
创建日期: 2024 年
`;

function createTestFiles() {
  if (!fs.existsSync(fixturesDir)) {
    fs.mkdirSync(fixturesDir, { recursive: true });
  }

  console.log('创建测试文件...\n');

  fs.writeFileSync(path.join(fixturesDir, 'test.md'), testMarkdown);
  console.log('✓ 创建 test.md');

  fs.writeFileSync(path.join(fixturesDir, 'test.html'), testHTML);
  console.log('✓ 创建 test.html');

  fs.writeFileSync(path.join(fixturesDir, 'test.txt'), testText);
  console.log('✓ 创建 test.txt');

  console.log('\n测试文件创建完成！');
}

createTestFiles();
