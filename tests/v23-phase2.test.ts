import { protectRichBlocks, renderRichMarkdown, getKatexCss, getHighlightCss } from '../src/converter/markdown-rich';

describe('v2.3 阶段 2：Markdown 富媒体离线渲染', () => {
  test('占位符保护：块级/行内公式与代码块不互相干扰', () => {
    const md = '行内 $a+b$ 与代码 `$x$`\n\n$$\nE = mc^2\n$$\n\n```mermaid\ngraph TD\nA-->B\n```\n\n```js\nconst a = "$not math$";\n```';
    const { text, placeholders } = protectRichBlocks(md, true);
    expect(placeholders.filter(p => p.kind === 'math')).toHaveLength(2);
    expect(placeholders.filter(p => p.kind === 'mermaid')).toHaveLength(1);
    expect(text).toContain('`');
    expect(placeholders.find(p => p.kind === 'mermaid')?.expr).toContain('A-->B');
    expect(placeholders.find(p => p.kind === 'math' && p.displayMode)?.expr).toBe('E = mc^2');
  });

  test('renderMermaid=false 时不提取 mermaid 块', () => {
    const { placeholders } = protectRichBlocks('```mermaid\ngraph TD\nA-->B\n```', false);
    expect(placeholders).toHaveLength(0);
  });

  test('KaTeX 公式离线渲染为 katex HTML', async () => {
    const res = await renderRichMarkdown('公式 $x^2 + y^2 = z^2$ 与 $$\\frac{1}{2}$$', { renderMermaid: false });
    expect(res.html).toContain('katex');
    expect(res.warnings).toHaveLength(0);
    expect(res.css).toContain('data:font/woff2;base64,');
  });

  test('highlight.js 常用语言子集高亮', async () => {
    const res = await renderRichMarkdown('```ts\nconst x: number = 42;\n```', { renderMermaid: false });
    expect(res.html).toContain('hljs');
  });

  test('危险脚本清洗仍然生效', async () => {
    const res = await renderRichMarkdown('<script>alert(1)</script>\n\n[bad](javascript:alert(2))', { renderMermaid: false });
    expect(res.html).not.toContain('<script>');
    expect(res.html).not.toContain('alert(1)');
    expect(res.html).not.toMatch(/href\s*=\s*["']?javascript:/i);
  });

  test('Mermaid 渲染成功时内联 SVG', async () => {
    const res = await renderRichMarkdown('```mermaid\ngraph TD\nA-->B\n```', {
      mermaidRenderer: async () => '<svg viewBox="0 0 100 100"><rect width="10" height="10"/></svg>'
    });
    expect(res.html).toContain('fcd-mermaid');
    expect(res.html).toContain('<svg');
    expect(res.warnings).toHaveLength(0);
  });

  test('Mermaid 渲染失败时降级为原始代码块并收集告警', async () => {
    const res = await renderRichMarkdown('```mermaid\ngraph TD\nA-->B\n```', {
      mermaidRenderer: async () => { throw new Error('syntax error'); }
    });
    expect(res.html).toContain('fcd-mermaid-fallback');
    expect(res.html).toContain('A--&gt;B');
    expect(res.warnings.some(w => w.code === 'MERMAID_ERROR')).toBe(true);
  });

  test('Mermaid 渲染超时时降级并收集 TIMEOUT 告警', async () => {
    const res = await renderRichMarkdown('```mermaid\ngraph TD\nA-->B\n```', {
      mermaidTimeoutMs: 50,
      mermaidRenderer: () => new Promise<string>(resolve => setTimeout(() => resolve('<svg></svg>'), 500))
    });
    expect(res.warnings.some(w => w.code === 'MERMAID_TIMEOUT')).toBe(true);
  });

  test('无注入渲染器时 Mermaid 降级', async () => {
    const res = await renderRichMarkdown('```mermaid\ngraph LR\nX-->Y\n```');
    expect(res.warnings.some(w => w.code === 'MERMAID_ERROR')).toBe(true);
  });

  test('CSS 辅助函数按主题返回不同配色', () => {
    expect(getHighlightCss('clean')).not.toBe(getHighlightCss('dark-code'));
    expect(getKatexCss().length).toBeGreaterThan(0);
  });
});
