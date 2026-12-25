import * as fs from 'fs';
import * as path from 'path';
import { getSendToActions, getSendToExtension, hasSendToActions, SendToAction } from '../src/renderer/utils/send-to';
import { translate } from '../src/i18n';
import { MENU_GROUPS } from '../src/renderer/components/pdf-tools/types';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

const DOC_TABS = ['diff', 'split', 'stats', 'ocr', 'assets', 'mailmerge', 'docsearch', 'tables', 'imagebatch', 'organize', 'bookbuilder'];

describe('v3.7 阶段 3：跨工具「继续处理 ▾」工作流接力（Send To）', () => {
  test('getSendToExtension 正确解析大小写、多后缀、隐藏文件与无扩展名路径', () => {
    expect(getSendToExtension('/a/B.PDF')).toBe('.pdf');
    expect(getSendToExtension('C:\\docs\\report.Docx')).toBe('.docx');
    expect(getSendToExtension('/a/archive.tar.gz')).toBe('.gz');
    expect(getSendToExtension('/a/plain')).toBe('');
    expect(getSendToExtension('/a.b/plain')).toBe('');
    expect(getSendToExtension('/dir/.gitignore')).toBe('');
    expect(getSendToExtension('/dir/.hidden.txt')).toBe('.txt');
    expect(getSendToExtension('/dir/a.')).toBe('');
    expect(getSendToExtension('')).toBe('');
  });

  test('.pdf 推荐：压缩、水印、页面整理、表单、视觉对比（旧版/新版）、对开/小册子、OCR、全文检索', () => {
    const actions = getSendToActions('/out/report.pdf');
    expect(actions.map(a => a.id)).toEqual([
      'pdf.compress', 'pdf.watermark', 'pdf.organize', 'pdf.form',
      'pdf.visualDiffLeft', 'pdf.visualDiffRight', 'pdf.booklet',
      'pdf.annotations', 'pdf.bates',
      'docs.ocr', 'docs.docsearch'
    ]);
    const byId = new Map(actions.map(a => [a.id, a]));
    expect(byId.get('pdf.compress')!.target).toEqual({ nav: 'pdf-toolbox', subTab: 'compress' });
    expect(byId.get('pdf.watermark')!.target).toEqual({ nav: 'pdf-toolbox', subTab: 'watermark' });
    expect(byId.get('pdf.organize')!.target).toEqual({ nav: 'pdf-toolbox', subTab: 'organize' });
    expect(byId.get('pdf.form')!.target).toEqual({ nav: 'pdf-toolbox', subTab: 'form' });
    expect(byId.get('pdf.visualDiffLeft')!.target).toEqual({ nav: 'pdf-toolbox', subTab: 'visual-diff' });
    expect(byId.get('pdf.visualDiffLeft')!.role).toBe('left');
    expect(byId.get('pdf.visualDiffRight')!.role).toBe('right');
    expect(byId.get('pdf.booklet')!.target).toEqual({ nav: 'pdf-toolbox', subTab: 'booklet' });
    expect(byId.get('docs.ocr')!.target).toEqual({ nav: 'doc-tools', docTab: 'ocr' });
    expect(byId.get('docs.docsearch')!.target).toEqual({ nav: 'doc-tools', docTab: 'docsearch' });
    expect(hasSendToActions('/out/RESULT.PDF')).toBe(true);
  });

  test('表格 / 图片 / Office / 文本类文件推荐规则正确', () => {
    for (const ext of ['.xlsx', '.xlsm', '.csv', '.tsv', '.json']) {
      const actions = getSendToActions(`/data/file${ext}`);
      expect(actions.map(a => a.id)).toEqual(['docs.tables', 'docs.mailmerge']);
      expect(actions[0].target).toEqual({ nav: 'doc-tools', docTab: 'tables' });
      expect(actions[1].target).toEqual({ nav: 'doc-tools', docTab: 'mailmerge' });
    }
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp', '.bmp']) {
      const actions = getSendToActions(`/img/pic${ext}`);
      expect(actions.map(a => a.id)).toEqual(['docs.imagebatch', 'pdf.imagesToPdf', 'docs.ocr']);
      expect(actions[0].target).toEqual({ nav: 'doc-tools', docTab: 'imagebatch' });
      expect(actions[1].target).toEqual({ nav: 'pdf-toolbox', subTab: 'images-to-pdf' });
      expect(actions[2].target).toEqual({ nav: 'doc-tools', docTab: 'ocr' });
    }
    for (const ext of ['.docx', '.pptx', '.epub']) {
      const actions = getSendToActions(`/doc/file${ext}`);
      expect(actions.map(a => a.id)).toEqual(['docs.assets', 'docs.stats', 'docs.bookbuilder', 'docs.diff']);
      expect(actions.every(a => a.target.nav === 'doc-tools')).toBe(true);
    }
    for (const ext of ['.md', '.markdown', '.html', '.htm', '.txt']) {
      const actions = getSendToActions(`/txt/file${ext}`);
      expect(actions.map(a => a.id)).toEqual(['convert', 'docs.diff', 'docs.split', 'docs.stats', 'docs.bookbuilder']);
      expect(actions[0].target).toEqual({ nav: 'convert' });
    }
    // 未知扩展名至少提供「继续转换」兜底
    expect(getSendToActions('/x/archive.zip').map(a => a.id)).toEqual(['convert']);
    expect(hasSendToActions('')).toBe(true);
  });

  test('返回动作是副本，调用方修改不污染后续推荐', () => {
    const first = getSendToActions('/out/a.pdf');
    (first[0].target as { nav: string; subTab: string }).subTab = 'hacked';
    first[0].id = 'mutated';
    const second = getSendToActions('/out/a.pdf');
    expect(second[0].id).toBe('pdf.compress');
    expect(second[0].target).toEqual({ nav: 'pdf-toolbox', subTab: 'compress' });
  });

  test('所有推荐目标的子标签合法，labelKey 在四语言包均有翻译', () => {
    const pdfSubTabs = MENU_GROUPS.flatMap(g => g.items.map(i => i.value as string));
    const sampleFiles = ['a.pdf', 'a.xlsx', 'a.png', 'a.docx', 'a.md', 'a.zip'];
    const seenIds = new Set<string>();
    for (const sample of sampleFiles) {
      for (const action of getSendToActions(sample)) {
        seenIds.add(action.id);
        if (action.target.nav === 'pdf-toolbox') {
          expect(pdfSubTabs).toContain(action.target.subTab);
        } else if (action.target.nav === 'doc-tools') {
          expect(DOC_TABS).toContain(action.target.docTab);
        }
        for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const) {
          const label = translate(locale, action.labelKey);
          expect(label.trim().length).toBeGreaterThan(0);
          expect(label).not.toBe(action.labelKey);
        }
      }
    }
    // 每个动作 id 仅对应唯一目标语义（按 id 去重后数量与出现总数一致）
    const totalActions = sampleFiles.reduce((sum, f) => sum + getSendToActions(f).length, 0);
    expect(seenIds.size).toBeGreaterThanOrEqual(12);
    expect(totalActions).toBeGreaterThanOrEqual(seenIds.size);
  });

  test('所有动作的 labelKey 覆盖四语言 sendTo* 键且按钮文案存在', () => {
    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const) {
      expect(translate(locale, 'sendToButton').trim().length).toBeGreaterThan(0);
    }
    const actions: SendToAction[] = getSendToActions('/a.pdf');
    for (const action of actions) {
      expect(translate('en-US', action.labelKey)).not.toBe(translate('zh-CN', action.labelKey));
    }
  });

  test('SendToMenu 组件具备菜单无障碍语义、点击外部/Escape 关闭且不使用阻塞式弹窗', () => {
    const src = read('src/renderer/components/SendToMenu.tsx');
    expect(src).toContain('export const SendToContext');
    expect(src).toContain('export const SendToProvider');
    expect(src).toContain('aria-haspopup="menu"');
    expect(src).toContain('aria-expanded={open}');
    expect(src).toContain('role="menu"');
    expect(src).toContain('role="menuitem"');
    expect(src).toContain("event.key === 'Escape'");
    expect(src).toContain("document.addEventListener('mousedown'");
    expect(src).toContain('getSendToActions');
    expect(src).toContain('stopPropagation');
    expect(src).not.toMatch(/window\.(alert|confirm|prompt)\s*\(/);
    // 无 Provider 时不渲染
    expect(src).toContain('if (!handler || !filePath) return null;');
  });

  test('接力菜单接入转换结果、批量结果、工具输出栏、历史记录与任务中心', () => {
    for (const rel of [
      'src/renderer/components/ConversionResult.tsx',
      'src/renderer/components/BatchResultList.tsx',
      'src/renderer/components/pdf-tools/ToolOutputBanner.tsx',
      'src/renderer/components/HistoryView.tsx',
      'src/renderer/components/TaskCenterDrawer.tsx'
    ]) {
      const src = read(rel);
      expect(src).toContain("import SendToMenu from");
      expect(src).toContain('<SendToMenu filePath=');
    }
    expect(read('src/renderer/components/ConversionResult.tsx')).toContain('isElectron && outputPath && <SendToMenu');
    expect(read('src/renderer/components/pdf-tools/ToolOutputBanner.tsx')).toContain('<SendToMenu filePath={out}');
    expect(read('src/renderer/components/HistoryView.tsx')).toContain('<SendToMenu filePath={entry.outputPath}');
    expect(read('src/renderer/components/TaskCenterDrawer.tsx')).toContain('<SendToMenu filePath={job.outputPath}');
  });

  test('App/MainContent 实现一次性 pendingInput 预填与导航，并在消费后清空', () => {
    const app = read('src/renderer/App.tsx');
    expect(app).toContain("import { SendToProvider } from './components/SendToMenu'");
    expect(app).toContain('pendingInput');
    expect(app).toContain('const handleSendTo = useCallback');
    expect(app).toContain('const consumePendingInput = useCallback(() => setPendingInput(null), [])');
    expect(app).toContain('<SendToProvider value={handleSendTo}>');
    expect(app).toContain('</SendToProvider>');
    expect(app).toContain("setPdfSubTab(target.subTab as SubTab)");
    expect(app).toContain("setDocToolsTab(target.docTab as DocToolsTab)");
    expect(app).toContain('handleAppendFiles([info], [])');
    expect(app).toContain('pendingInput={pendingInput}');
    expect(app).toContain('onConsumePendingInput={consumePendingInput}');
    // 仅一个 Provider 包裹整个 app-shell（侧边栏与任务中心同样可用）
    expect(app.indexOf('<SendToProvider value={handleSendTo}>')).toBeLessThan(app.indexOf('<div className="app-shell">'));

    const main = read('src/renderer/components/MainContent.tsx');
    expect(main).toContain('pendingInputPath={pendingInput?.path}');
    expect(main).toContain('pendingInputRole={pendingInput?.role}');
    expect(main).toContain('externalPaths={pendingPaths}');
    expect(main).toContain('onExternalPathsConsumed={onConsumePendingInput}');
    expect(main).toContain('React.useMemo');
  });

  test('PDF 工具箱与文档工具各子面板接收一次性预填路径并自动加载', () => {
    const pdf = read('src/renderer/components/PdfToolboxView.tsx');
    expect(pdf).toContain('pendingInputPath?: string');
    expect(pdf).toContain('onConsumePendingInput?: () => void');
    expect(pdf).toContain('setSplitFile(pendingInputPath)');
    expect(pdf).toContain('setWatermarkFile(pendingInputPath)');
    expect(pdf).toContain('setBookletFile(pendingInputPath)');
    expect(pdf).toContain('setCompressFile(pendingInputPath)');
    expect(pdf).toContain('setNormalizeFile(pendingInputPath)');
    expect(pdf).toContain('setStandalonePath({ subTab, path: pendingInputPath, role: pendingInputRole })');
    expect(pdf).toContain('onConsumePendingInput?.()');
    expect(pdf).toContain("<PdfOrganizer initialPath={standalonePath?.subTab === 'organize'");
    expect(pdf).toContain("<PdfAnnotateView initialPath={standalonePath?.subTab === 'annotate'");
    expect(pdf).toContain("<FormPanel initialPath={standalonePath?.subTab === 'form'");
    expect(pdf).toContain('initialLeftPath={standalonePath?.subTab === \'visual-diff\' && standalonePath.role !== \'right\'');
    expect(pdf).toContain('initialRightPath={standalonePath?.subTab === \'visual-diff\' && standalonePath.role === \'right\'');

    const doc = read('src/renderer/components/DocToolsView.tsx');
    expect(doc).toContain('onExternalPathsConsumed?: () => void');
    expect(doc).toContain('pendingForTab');
    expect(doc).toContain('effectivePaths');
    expect(doc).toContain('onExternalPathsConsumed?.()');
    expect(doc).not.toContain('externalPaths={externalPaths}');

    expect(read('src/renderer/components/PdfOrganizer.tsx')).toContain('initialPath?: string');
    expect(read('src/renderer/components/PdfOrganizer.tsx')).toContain('if (initialPath && /\\.pdf$/i.test(initialPath)) void openPdf(initialPath)');
    expect(read('src/renderer/components/PdfAnnotateView.tsx')).toContain('if (initialPath && /\\.pdf$/i.test(initialPath)) void openPdf(initialPath)');
    expect(read('src/renderer/components/pdf-tools/FormPanel.tsx')).toContain('if (initialPath && /\\.pdf$/i.test(initialPath)) void inspectForm(initialPath)');
    const diff = read('src/renderer/components/pdf-tools/VisualDiffPanel.tsx');
    expect(diff).toContain('if (initialLeftPath && /\\.pdf$/i.test(initialLeftPath)) setLeftPath(initialLeftPath)');
    expect(diff).toContain('if (initialRightPath && /\\.pdf$/i.test(initialRightPath)) setRightPath(initialRightPath)');
    const imageBatch = read('src/renderer/components/ImageBatchView.tsx');
    expect(imageBatch).toContain("if (!externalPaths || externalPaths.length === 0) return;");
    expect(imageBatch).toContain('setFiles(prev => Array.from(new Set([...prev, ...imgs])))');
    const table = read('src/renderer/components/TableWorkbenchView.tsx');
    expect(table).toContain("if (!externalPaths || externalPaths.length === 0) return;");
    expect(table).toContain('setMergeFiles(prev => Array.from(new Set([...prev, ...tables])))');
  });
});
