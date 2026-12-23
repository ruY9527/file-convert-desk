import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '..');

describe('v2.4 阶段 3：冷启动与体积审计', () => {
  test('重型库无顶层静态导入（仅按需动态 import）', () => {
    const heavy = ['pdfjs-dist', 'xlsx', 'mammoth', 'katex', 'highlight.js', 'mermaid', '@napi-rs/canvas', 'pdf-lib', 'pdf-lib-with-encrypt', 'docx', 'jszip'];
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
      );
    for (const file of walk(path.join(root, 'src')).filter(f => /\.(ts|tsx)$/.test(f))) {
      const content = fs.readFileSync(file, 'utf-8');
      for (const lib of heavy) {
        // 允许 import type 与 await import；禁止顶层静态值导入
        const staticRe = new RegExp(`^import\\s+(?!type\\b)[^\\n]*from\\s+['"]${lib.replace('/', '\\/')}['"]`, 'm');
        expect({ file: path.basename(file), lib, staticImport: staticRe.test(content) }).toMatchObject({ staticImport: false });
      }
    }
  });

  test('前端产物不含源码映射或测试文件', () => {
    const assets = path.join(root, 'dist/renderer/assets');
    if (!fs.existsSync(assets)) return;
    const files = fs.readdirSync(assets);
    expect(files.some(f => f.endsWith('.map'))).toBe(false);
    expect(files.some(f => /test|spec/i.test(f))).toBe(false);
  });

  test('入口 HTML 仅加载入口 chunk（重型库拆分为动态 chunk）', () => {
    const html = fs.readFileSync(path.join(root, 'dist/renderer/index.html'), 'utf-8');
    const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatch(/assets\/index-.*\.js$/);
  });

  test('electron-builder files 过滤源码映射与测试文件', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
    expect(pkg.build.files).toContain('!dist/**/*.map');
    expect(pkg.build.files).toContain('!dist/**/*.test.js');
  });
});
