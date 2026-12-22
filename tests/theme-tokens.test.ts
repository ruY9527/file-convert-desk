import * as fs from 'fs';
import * as path from 'path';
import { DEFAULT_SETTINGS } from '../src/types';
import { normalizeSettings } from '../src/main/settings-store';
import { buildPdfHtml } from '../src/converter/pdf-styles';

const tokensCss = fs.readFileSync(path.join(__dirname, '../src/renderer/styles/tokens.css'), 'utf-8');
const globalCss = fs.readFileSync(path.join(__dirname, '../src/renderer/styles/global.css'), 'utf-8');

describe('阶段 1：深色模式与语义化设计令牌', () => {
  test('tokens.css 提供 light / dark 两套完整变量', () => {
    expect(tokensCss).toContain('html[data-theme=\'light\']');
    expect(tokensCss).toContain('html[data-theme=\'dark\']');
    const required = [
      '--bg-canvas', '--bg-surface', '--bg-elevated', '--bg-muted',
      '--text-primary', '--text-secondary', '--text-muted', '--text-inverse',
      '--border-subtle', '--border-default', '--color-primary',
      '--color-success', '--color-warning', '--color-error',
      '--color-success-bg', '--color-error-bg', '--diff-added-bg', '--diff-removed-bg'
    ];
    const lightBlock = tokensCss.slice(tokensCss.indexOf("html[data-theme='light']"), tokensCss.indexOf("html[data-theme='dark']"));
    const darkBlock = tokensCss.slice(tokensCss.indexOf("html[data-theme='dark']"));
    for (const token of required) {
      expect(lightBlock).toContain(token);
      expect(darkBlock).toContain(token);
    }
  });

  test('global.css 通过 @import 引入令牌且无硬编码色值', () => {
    expect(globalCss).toContain("@import './tokens.css'");
    expect(globalCss).not.toMatch(/#[0-9a-fA-F]{3,6}/);
  });

  test('themeMode 默认 system，非法值回退默认', () => {
    expect(DEFAULT_SETTINGS.themeMode).toBe('system');
    expect(normalizeSettings({}).themeMode).toBe('system');
    expect(normalizeSettings({ themeMode: 'dark' }).themeMode).toBe('dark');
    expect(normalizeSettings({ themeMode: 'light' }).themeMode).toBe('light');
    expect(normalizeSettings({ themeMode: 'invalid' }).themeMode).toBe('system');
  });

  test('UI 深色模式与 PDF 打印主题解耦：默认打印样式仍为白底', () => {
    const html = buildPdfHtml('<p>正文内容</p>');
    expect(html).toContain('color: #333');
    expect(html).not.toContain('color: #f0f0f0');
    expect(html).not.toContain('data-theme');
    expect(html).not.toContain('--bg-canvas');
  });
});
