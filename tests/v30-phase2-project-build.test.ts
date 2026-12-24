import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  ConversionProject, computeFingerprint, exportProjectFile, isFingerprintUnchanged,
  loadProjects, normalizeProject, parseImportedProject, planProjectBuild,
  resolveProjectOptions, saveProjects, summarizeBuild, upsertProject, deleteProject
} from '../src/main/project-store';
import { BUILTIN_PRESETS } from '../src/main/preset-store';

function makeProject(overrides: Partial<ConversionProject> = {}): ConversionProject {
  return {
    id: 'proj-test',
    name: '测试项目',
    sources: [],
    outputDir: '',
    presetId: 'academic-pdf',
    incremental: true,
    fileFingerprints: {},
    ...overrides
  };
}

describe('v3.0 阶段 2：项目级一键构建与增量指纹', () => {
  let tmp: string;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-project-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  const writeSource = (name: string, content: string) => {
    const p = path.join(tmp, name);
    fs.writeFileSync(p, content, 'utf-8');
    return p;
  };

  test('computeFingerprint 反映 mtimeMs + size，文件删除后返回 null', () => {
    const src = writeSource('a.md', '# Hello');
    const fp = computeFingerprint(src);
    expect(fp).not.toBeNull();
    expect(fp!.size).toBe(Buffer.byteLength('# Hello', 'utf-8'));
    expect(typeof fp!.mtimeMs).toBe('number');
    fs.unlinkSync(src);
    expect(computeFingerprint(src)).toBeNull();
  });

  test('isFingerprintUnchanged：指纹一致且目标存在才跳过', () => {
    const src = writeSource('a.md', '# Hello');
    const out = path.join(tmp, 'out', 'a.pdf');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, 'pdf');
    const fp = computeFingerprint(src)!;
    const prev = { ...fp, outputPath: out };
    expect(isFingerprintUnchanged(src, prev)).toBe(true);
    // 目标文件被删除 → 即使源未变也必须重建
    fs.unlinkSync(out);
    expect(isFingerprintUnchanged(src, prev)).toBe(false);
    // 源内容修改（size 变化）→ 必须重建
    fs.writeFileSync(out, 'pdf');
    fs.writeFileSync(src, '# Hello World Modified');
    expect(isFingerprintUnchanged(src, prev)).toBe(false);
  });

  test('planProjectBuild：未变动且目标存在的文件跳过，变动/无目标的文件进入 toBuild', () => {
    const srcDir = path.join(tmp, 'src');
    const outDir = path.join(tmp, 'out');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });
    const srcA = path.join(srcDir, 'a.md');
    const srcB = path.join(srcDir, 'b.md');
    fs.writeFileSync(srcA, '# A', 'utf-8');
    fs.writeFileSync(srcB, '# B', 'utf-8');
    const outA = path.join(outDir, 'a.pdf');
    fs.writeFileSync(outA, 'pdf');
    const fpA = { ...computeFingerprint(srcA)!, outputPath: outA };
    const project = makeProject({
      sources: [srcDir],
      outputDir: outDir,
      fileFingerprints: { [srcA]: fpA }
    });
    const plan = planProjectBuild(project, false);
    expect(plan.skipped).toEqual([srcA]);
    expect(plan.toBuild).toEqual([srcB]);
    expect(plan.missing).toEqual([]);

    // 强制全量重跑：即使指纹一致也全部进入 toBuild
    const forced = planProjectBuild(project, true);
    expect(forced.skipped).toEqual([]);
    expect(forced.toBuild.sort()).toEqual([srcA, srcB].sort());
  });

  test('incremental === false 时即使指纹一致也全部重建', () => {
    const src = writeSource('a.md', '# A');
    const out = path.join(tmp, 'out', 'a.pdf');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, 'pdf');
    const project = makeProject({
      sources: [src],
      outputDir: path.join(tmp, 'out'),
      incremental: false,
      fileFingerprints: { [src]: { ...computeFingerprint(src)!, outputPath: out } }
    });
    const plan = planProjectBuild(project, false);
    expect(plan.toBuild).toEqual([src]);
    expect(plan.skipped).toEqual([]);
  });

  test('resolveProjectOptions 使用预设目标格式并稳定落在 outputDir', () => {
    const project = makeProject({ outputDir: path.join(tmp, 'out'), presetId: 'blog-md' });
    const options = resolveProjectOptions(project, BUILTIN_PRESETS);
    expect(options.targetFormat).toBe('md');
    expect(options.outputDir).toBe(path.join(tmp, 'out'));
    expect(options.allowOverwrite).toBe(true);
    expect(options.conflictStrategy).toBe('overwrite-confirm');
    expect(options.imageExportMode).toBe('folder');
  });

  test('summarizeBuild 正确汇总转换/跳过/失败', () => {
    const plan = { toBuild: ['a', 'b'], skipped: ['c'], missing: ['d'] };
    const summary = summarizeBuild(plan, [
      { inputPath: 'a', success: true, outputPath: 'a.pdf' },
      { inputPath: 'b', success: false, error: 'boom' }
    ]);
    expect(summary.converted).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(summary.failed).toBe(2); // b 失败 + d 缺失
    expect(summary.outputs).toEqual(['a.pdf']);
    expect(summary.failedPaths.map(f => f.inputPath)).toEqual(['d', 'b']);
  });

  test('projects.json 读写与增删改，导入导出 .fcd-project.json', () => {
    expect(loadProjects(tmp)).toEqual([]);
    const project = makeProject({
      name: '归档', sources: [tmp], outputDir: path.join(tmp, 'out'),
      fileFingerprints: { '/a.md': { mtimeMs: 1, size: 2, outputPath: '/a.pdf' } }
    });
    upsertProject(tmp, project);
    expect(loadProjects(tmp)).toHaveLength(1);
    expect(loadProjects(tmp)[0].fileFingerprints['/a.md'].outputPath).toBe('/a.pdf');

    const json = exportProjectFile(project);
    expect(json).toContain('"kind": "fcd-project"');
    const imported = parseImportedProject(json, new Set([project.id]));
    expect(imported).not.toBeNull();
    expect(imported!.id).not.toBe(project.id); // ID 冲突换新
    expect(imported!.name).toBe('归档');
    expect(parseImportedProject('{bad json', new Set())).toBeNull();

    upsertProject(tmp, imported!);
    expect(loadProjects(tmp)).toHaveLength(2);
    deleteProject(tmp, project.id);
    expect(loadProjects(tmp)).toHaveLength(1);
    saveProjects(tmp, [project]);
    expect(loadProjects(tmp)).toHaveLength(1);
  });

  test('normalizeProject 容错清洗非法字段', () => {
    expect(normalizeProject({ name: '', outputDir: '/out' })).toBeNull();
    const p = normalizeProject({
      name: '  合法项目  ', outputDir: '/out', sources: ['/a', '/a', ''],
      fileFingerprints: { '/a': { mtimeMs: 10, size: 20, outputPath: '/a.pdf' }, '/b': 'bad' }
    });
    expect(p!.name).toBe('合法项目');
    expect(p!.sources).toEqual(['/a']);
    expect(Object.keys(p!.fileFingerprints)).toEqual(['/a']);
    expect(p!.incremental).toBe(true);
  });
});
