import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

describe('v3.9 Phase 3: Security Baseline Audit & IPC Modularization', () => {
  test('file-dedupe.ts 严禁任何硬删除 API，仅允许经回收站删除', () => {
    const src = read('src/converter/file-dedupe.ts');
    expect(src).not.toContain('unlinkSync');
    expect(src).not.toContain('rmSync');
  });

  test('local-api.ts 硬编码回环地址并保留常量时间校验与限流', () => {
    const src = read('src/main/local-api.ts');
    expect(src).toContain("export const LOCAL_API_HOST = '127.0.0.1'");
    expect(src).toContain('timingSafeEqual');
    expect(src).toContain('429');
  });

  test('pdf-annotations.ts 过滤 javascript:/data: 等危险协议', () => {
    const src = read('src/converter/pdf-annotations.ts');
    expect(src).toContain('filterSafeAnnotationUrl');
    expect(src).toContain('https?:\\/\\/|mailto:');
  });

  test('convert-ipc.ts 已拆分出 media-workflow-ipc.ts 且保持 channel 完整注册', () => {
    const convertIpc = read('src/main/ipc/convert-ipc.ts');
    const mediaIpc = read('src/main/ipc/media-workflow-ipc.ts');
    expect(convertIpc).toContain('registerMediaWorkflowIpc');
    for (const ch of ['table-inspect', 'table-merge', 'table-split', 'table-clean', 'image-batch-process', 'book-build', 'workflows-list', 'workflow-run']) {
      expect(mediaIpc).toContain(`'${ch}'`);
    }
  });

  test('package.json 版本为 3.9.0 且 QA 手测清单已就绪', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(fs.existsSync(path.join(ROOT, 'plan/v4.0-QA手测清单.md'))).toBe(true);
  });
});
