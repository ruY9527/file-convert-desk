import { getSendToActions } from '../src/renderer/utils/send-to';
import { dryRunDocReplace, replaceDocumentsInCopy, escapeHtmlReplacementText } from '../src/converter/doc-replace';

describe('v4.3 Phase 2 & 3: SendTo preflight & doc-replace entry', () => {
  test('SendToMenu 为高频外发格式提供外发合规体检接力入口', () => {
    for (const file of ['report.pdf', 'contract.docx', 'data.csv', 'photo.jpg', 'notes.md']) {
      const actions = getSendToActions(file);
      expect(actions.some(a => a.id === 'docs.preflight' && a.labelKey === 'docToolsTabPreflight')).toBe(true);
    }
  });

  test('doc-replace 独立入口完整导出且实体转义正确', () => {
    expect(typeof dryRunDocReplace).toBe('function');
    expect(typeof replaceDocumentsInCopy).toBe('function');
    expect(escapeHtmlReplacementText('<script>"x"</script>')).toBe('&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
  });
});
