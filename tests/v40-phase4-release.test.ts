import * as fs from 'fs';
import * as path from 'path';
import { RELEASE_NOTES } from '../src/renderer/config/release-notes';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

describe('v4.0.0 Milestone Release Alignment', () => {
  test('package.json / CHANGELOG / README / release-notes / website 全部对齐 4.0.0', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.version).toBe('4.0.0');
    expect(RELEASE_NOTES[0].version).toBe('4.0.0');
    expect(read('CHANGELOG.md')).toContain('## v4.0.0');
    expect(read('README.md')).toContain('v4.0.0');
    const site = read('website/src/config/site.ts');
    expect(site).toContain('v4.0 · 完全离线');
    expect(site).toContain('v4.0 · Fully Offline');
    expect(read('src/main/mcp-server.ts')).toContain("deps.version || '4.0.0'");
  });
});
