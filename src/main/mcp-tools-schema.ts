/**
 * v5.2：MCP 静态工具 schema 定义（25 个原子工具，严格白名单保护）。
 */
export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'convert_document',
    description: '将白名单目录内的文档转换为目标格式，输出到白名单目录内',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的源文件绝对路径' },
        targetFormat: { type: 'string', description: '目标格式，如 pdf / docx / md / html / txt / xlsx / csv' },
        outputDir: { type: 'string', description: '可选：白名单目录内的输出目录' },
        presetId: { type: 'string', description: '可选：预设 ID' },
        pageRanges: { type: 'string', description: '可选：PDF 页码范围，如 1-3, 5' }
      },
      required: ['inputPath', 'targetFormat']
    }
  },
  {
    name: 'get_document_stats',
    description: '统计白名单目录内文档的字数、字符数、段落与预计阅读时长',
    inputSchema: {
      type: 'object',
      properties: { inputPath: { type: 'string', description: '白名单目录内的文件绝对路径' } },
      required: ['inputPath']
    }
  },
  {
    name: 'extract_pdf_pages',
    description: '按页码范围提取或拆分白名单目录内的 PDF 页面',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的 PDF 路径' },
        pageRanges: { type: 'string', description: '页码范围，如 1-3, 5' },
        outputDir: { type: 'string', description: '白名单目录内的输出目录' },
        mode: { type: 'string', enum: ['extract-single', 'split-multiple'], description: '提取合并或逐页拆分' }
      },
      required: ['inputPath', 'pageRanges', 'outputDir']
    }
  },
  {
    name: 'redact_text',
    description: '纯内存脱敏文本（手机号/身份证/邮箱/银行卡/IP/自定义），不写盘、不回传原始敏感内容',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '待脱敏文本' },
        rules: { type: 'object', description: '可选：启用的规则开关，如 { "phone": true, "email": true }' }
      },
      required: ['text']
    }
  },
  {
    name: 'diff_documents',
    description: '对比白名单目录内两份文档的行级差异，返回摘要与前 50 条差异行',
    inputSchema: {
      type: 'object',
      properties: {
        leftPath: { type: 'string', description: '左侧文件绝对路径' },
        rightPath: { type: 'string', description: '右侧文件绝对路径' }
      },
      required: ['leftPath', 'rightPath']
    }
  },
  {
    name: 'list_presets',
    description: '列出可用转换预设（无需参数，不访问文件系统路径）',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'list_supported_formats',
    description: '返回动态能力表（输入格式到目标格式列表）',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'merge_pdfs',
    description: '将白名单目录内多个 PDF 合并为一个 PDF，输出到白名单目录内',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的 PDF 绝对路径列表' },
        outputPath: { type: 'string', description: '白名单目录内的输出 PDF 路径' }
      },
      required: ['inputPaths', 'outputPath']
    }
  },
  {
    name: 'compress_pdf',
    description: '压缩白名单目录内的 PDF 并输出到白名单目录内',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的 PDF 路径' },
        outputPath: { type: 'string', description: '白名单目录内的输出 PDF 路径' },
        preset: { type: 'string', enum: ['light', 'balanced', 'extreme'], description: '压缩预设，默认 balanced' }
      },
      required: ['inputPath', 'outputPath']
    }
  },
  {
    name: 'run_project',
    description: '执行项目增量/全量构建；项目所有 sources（含展开路径）与 outputDir 必须全部在白名单内',
    inputSchema: {
      type: 'object',
      properties: {
        projectIdOrName: { type: 'string', description: '项目 ID 或名称' },
        force: { type: 'boolean', description: '是否忽略增量指纹全量重建' }
      },
      required: ['projectIdOrName']
    }
  },
  {
    name: 'search_documents',
    description: '跨格式离线检索白名单目录内的文档（PDF/DOCX/XLSX/PPTX/EPUB/MD/HTML/TXT/CSV/JSON/YAML），返回命中位置与摘要',
    inputSchema: {
      type: 'object',
      properties: {
        targetPath: { type: 'string', description: '白名单目录内的文件或目录绝对路径' },
        query: { type: 'string', description: '检索关键词或正则表达式' },
        isRegex: { type: 'boolean', description: '可选：是否按正则表达式检索' },
        ignoreCase: { type: 'boolean', description: '可选：忽略大小写' },
        extensions: { type: 'array', items: { type: 'string' }, description: '可选：扩展名过滤，如 ["pdf", "docx"]' },
        maxHits: { type: 'number', description: '可选：每个文件最大命中数，默认 50' }
      },
      required: ['targetPath', 'query']
    }
  },
  {
    name: 'mail_merge',
    description: '离线模板批量生成：DOCX/MD/HTML 模板 + XLSX/CSV/JSON 数据表，按行批量输出 PDF/DOCX/HTML/MD 到白名单目录内',
    inputSchema: {
      type: 'object',
      properties: {
        templatePath: { type: 'string', description: '白名单目录内的模板路径（.docx/.md/.html）' },
        dataPath: { type: 'string', description: '白名单目录内的数据表路径（.xlsx/.csv/.json）' },
        targetFormat: { type: 'string', enum: ['pdf', 'docx', 'html', 'md'], description: '目标输出格式' },
        outputDir: { type: 'string', description: '白名单目录内的输出目录' },
        nameTemplate: { type: 'string', description: '可选：文件名模板，如 {{部门}}-{{姓名}}' },
        maxRows: { type: 'number', description: '可选：最大生成行数（默认 1000）' }
      },
      required: ['templatePath', 'dataPath', 'targetFormat', 'outputDir']
    }
  },
  {
    name: 'inspect_pdf_form',
    description: '读取白名单目录内 PDF 的 AcroForm 表单字段列表与当前值，并检测是否为 XFA 表单',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的 PDF 绝对路径' }
      },
      required: ['inputPath']
    }
  },
  {
    name: 'extract_pdf_forms_to_table',
    description: '批量提取白名单目录内多份已填写 PDF 表单的字段并汇总导出为 CSV/XLSX/JSON',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的 PDF 表单路径列表' },
        outputPath: { type: 'string', description: '白名单目录内的输出表格路径' },
        format: { type: 'string', enum: ['csv', 'xlsx', 'json'], description: '输出格式，默认 xlsx' },
        escapeFormulaInjection: { type: 'boolean', description: '可选：是否对 = + - @ 开头单元格转义防公式注入' }
      },
      required: ['inputPaths', 'outputPath']
    }
  },
  {
    name: 'merge_tables',
    description: '合并白名单目录内的多份 Excel/CSV/TSV/JSON 表格（纵向列头对齐或多 Sheet）',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的表格文件路径列表（至少 2 个）' },
        outputPath: { type: 'string', description: '白名单目录内的输出文件路径' },
        mode: { type: 'string', enum: ['vertical', 'multi-sheet'], description: '合并模式，默认 vertical' },
        includeSourceColumn: { type: 'boolean', description: '可选：纵向合并时附带 _source_file 列' }
      },
      required: ['inputPaths', 'outputPath']
    }
  },
  {
    name: 'extract_pdf_annotations',
    description: '离线提取白名单目录内 PDF 的高亮/便签/批注与安全超链接（过滤 javascript: 协议）',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的 PDF 绝对路径' },
        pageRanges: { type: 'string', description: '可选：页码范围，如 1-10' },
        includeLinks: { type: 'boolean', description: '可选：是否包含超链接，默认 true' },
        format: { type: 'string', enum: ['md', 'csv', 'json'], description: '可选：返回格式' }
      },
      required: ['inputPath']
    }
  },
  {
    name: 'apply_bates_numbering',
    description: '对白名单目录内多份 PDF 执行跨文档连续贝茨编号并输出起止索引 CSV',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的 PDF 路径列表' },
        outputDir: { type: 'string', description: '白名单目录内的输出目录' },
        prefix: { type: 'string', description: '可选：前缀，如 CASE-' },
        digits: { type: 'number', description: '可选：数字位数（1~12），默认 6' },
        startNumber: { type: 'number', description: '可选：起始编号，默认 1' }
      },
      required: ['inputPaths', 'outputDir']
    }
  },
  {
    name: 'audit_preflight',
    description: '对白名单目录内的文档/图片/表格执行离线外发前合规体检（支持行业模板与自定义关键词）',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的文件路径列表' },
        profile: { type: 'string', enum: ['general', 'legal', 'finance', 'dev-secrets'], description: '可选：合规规则模板，默认 general' },
        customKeywords: { type: 'array', items: { type: 'string' }, description: '可选：附加敏感关键词列表' }
      },
      required: ['inputPaths']
    }
  },
  {
    name: 'run_workflow',
    description: '按 Workflow Studio v2 节点顺序执行已保存的工作流，输入与输出路径必须全部在白名单内',
    inputSchema: {
      type: 'object',
      properties: {
        workflowIdOrName: { type: 'string', description: '工作流 ID 或名称' },
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的输入文件路径列表' },
        outputDir: { type: 'string', description: '白名单目录内的输出目录' }
      },
      required: ['workflowIdOrName', 'inputPaths', 'outputDir']
    }
  },
  {
    name: 'apply_preflight_safe_fixes',
    description: '对白名单目录内的文件生成安全修复副本（PDF 清元数据并展平表单、CSV 防公式注入、图片去 EXIF），绝不覆盖源文件',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的待修复文件路径列表' },
        outputDir: { type: 'string', description: '白名单目录内的独立输出目录' }
      },
      required: ['inputPaths', 'outputDir']
    }
  },
  {
    name: 'analyze_pdf',
    description: '深度分析白名单目录内 PDF 的页数、页面尺寸分布、加密/表单/元数据状态与优化建议',
    inputSchema: {
      type: 'object',
      properties: {
        inputPath: { type: 'string', description: '白名单目录内的 PDF 绝对路径' }
      },
      required: ['inputPath']
    }
  },
  {
    name: 'build_delivery_package',
    description: '将白名单目录内的文件打包为自包含合规交付 .zip（含 SHA256SUMS.txt、MANIFEST.json、INDEX.md 与可选体检报告）',
    inputSchema: {
      type: 'object',
      properties: {
        inputPaths: { type: 'array', items: { type: 'string' }, description: '白名单目录内的待封包文件路径列表' },
        outputZipPath: { type: 'string', description: '白名单目录内的输出 .zip 路径' },
        packageName: { type: 'string', description: '可选：交付包名称' },
        includePreflightReport: { type: 'boolean', description: '可选：是否附带 Pre-flight 合规报告' }
      },
      required: ['inputPaths', 'outputZipPath']
    }
  },
  {
    name: 'summarize_table',
    description: '对白名单目录内的 Excel/CSV/TSV 按分组列聚合 count/sum/avg/min/max 并返回结构化汇总与 Markdown',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: '白名单目录内的表格绝对路径' },
        groupBy: { type: 'string', description: '分组列名' },
        valueColumn: { type: 'string', description: '可选：数值指标列名' }
      },
      required: ['filePath', 'groupBy']
    }
  },
  {
    name: 'validate_schema',
    description: '从白名单目录内的样本 JSON/YAML 推断轻量 Schema 并校验目标数据文件，返回缺失字段与类型错误路径',
    inputSchema: {
      type: 'object',
      properties: {
        samplePath: { type: 'string', description: '白名单目录内的样本 JSON/YAML 路径' },
        targetPath: { type: 'string', description: '白名单目录内的待校验 JSON/YAML 路径' }
      },
      required: ['samplePath', 'targetPath']
    }
  },
  {
    name: 'lint_filenames',
    description: '扫描白名单目录内文件命名规范，检出跨平台非法字符、Windows 保留名、尾随空格/句点、路径超长与大小写冲突',
    inputSchema: {
      type: 'object',
      properties: {
        rootDir: { type: 'string', description: '白名单目录内的待体检目录绝对路径' }
      },
      required: ['rootDir']
    }
  }
];
