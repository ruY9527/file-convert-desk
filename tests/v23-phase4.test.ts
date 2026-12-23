import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '..');

describe('v2.3 阶段 4：CI/CD 工作流与打包配置', () => {
  test('ci.yml 跨平台矩阵并包含 typecheck/build/test', () => {
    const ci = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf-8');
    expect(ci).toContain('windows-latest');
    expect(ci).toContain('macos-latest');
    expect(ci).toContain('npm run typecheck');
    expect(ci).toContain('npm run build');
    expect(ci).toContain('npm test');
    expect(ci).not.toContain('\t');
  });

  test('release.yml 含 Tag 触发、SHA256SUMS.txt 与 Draft Release', () => {
    const rel = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf-8');
    expect(rel).toContain("'v*'");
    expect(rel).toContain('SHA256SUMS.txt');
    expect(rel).toContain('draft: true');
    expect(rel).not.toContain('\t');
  });

  test('electron-builder files 过滤源码映射与测试文件', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
    expect(pkg.build.files).toContain('dist/**/*');
    expect(pkg.build.files.some((f: string) => f.includes('*.map'))).toBe(true);
    expect(pkg.build.files.some((f: string) => f.includes('*.test.js'))).toBe(true);
  });
});
