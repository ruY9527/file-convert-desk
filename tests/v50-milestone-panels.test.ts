import * as fs from 'fs';
import * as path from 'path';
import { RELEASE_NOTES } from '../src/renderer/config/release-notes';

const ROOT = path.resolve(__dirname, '..');

describe('v5.0.0 Milestone: Offline Workbench UI Panels & Alignment', () => {
  test('8 个 v5.0 新可视化面板文件全部就绪并接入懒加载', () => {
    const panels = [
      'src/renderer/components/pdf-tools/CoverTocPanel.tsx',
      'src/renderer/components/pdf-tools/PdfAnalyzerPanel.tsx',
      'src/renderer/components/pdf-tools/SideBySidePanel.tsx',
      'src/renderer/components/DeliveryCenterView.tsx',
      'src/renderer/components/TablePrivacyView.tsx',
      'src/renderer/components/TextCleanerView.tsx',
      'src/renderer/components/DataDiffAndSiteView.tsx',
      'src/renderer/components/ContactSheetView.tsx'
    ];
    for (const rel of panels) {
      expect(fs.existsSync(path.join(ROOT, rel))).toBe(true);
    }

    const pdfView = fs.readFileSync(path.join(ROOT, 'src/renderer/components/PdfToolboxView.tsx'), 'utf-8');
    expect(pdfView).toContain('CoverTocPanel');
    expect(pdfView).toContain('PdfAnalyzerPanel');
    expect(pdfView).toContain('SideBySidePanel');

    const docView = fs.readFileSync(path.join(ROOT, 'src/renderer/components/DocToolsView.tsx'), 'utf-8');
    expect(docView).toContain('DeliveryCenterView');
    expect(docView).toContain('TablePrivacyView');
    expect(docView).toContain('TextCleanerView');
    expect(docView).toContain('DataDiffAndSiteView');
    expect(docView).toContain('ContactSheetView');
  });

  test('package.json 与 release-notes 包含 5.0.0 里程碑且主版本 >= 5', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
    const [major] = String(pkg.version).split('.').map(Number);
    expect(major).toBeGreaterThanOrEqual(5);
    expect(RELEASE_NOTES.some(n => n.version === '5.0.0')).toBe(true);
  });
});
