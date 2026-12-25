import { inferSchema, validateAgainstSchema } from '../src/converter/schema-validator';
import { lintSingleFilename } from '../src/converter/filename-lint';

describe('v5.1 Phase 2: Schema Validator & Filename Lint', () => {
  test('inferSchema 与 validateAgainstSchema 准确检出缺字段与类型错误', () => {
    const schema = inferSchema({ id: 1, name: 'Alice', tags: ['a'] });
    expect(validateAgainstSchema({ id: 2, name: 'Bob', tags: ['x'] }, schema).valid).toBe(true);

    const bad = validateAgainstSchema({ id: 'wrong', tags: [123] }, schema);
    expect(bad.valid).toBe(false);
    expect(bad.issues.some(i => i.path === 'name' && i.message.includes('必填'))).toBe(true);
    expect(bad.issues.some(i => i.path === 'id')).toBe(true);
    expect(bad.issues.some(i => i.path === 'tags[0]')).toBe(true);
  });

  test('lintSingleFilename 识别非法字符、Windows 保留名与尾随空格', () => {
    expect(lintSingleFilename('CON.txt')[0].code).toBe('reserved-name');
    expect(lintSingleFilename('bad:name.pdf')[0].code).toBe('illegal-char');
    expect(lintSingleFilename('trail.md ')[0].code).toBe('trailing-space-dot');
    expect(lintSingleFilename('clean-file.pdf')).toHaveLength(0);
  });
});
