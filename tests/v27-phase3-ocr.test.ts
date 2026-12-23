import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  DEFAULT_OCR_THRESHOLD, extractLineConfidences, findLowConfidenceLines,
  listOcrLanguages, importOcrLanguage, deleteOcrLanguage, assertOcrLanguagesAvailable
} from '../src/converter/ocr-service';

describe('v2.7 阶段 3：OCR 行级置信度透传与校对', () => {
  const sampleData = {
    text: '第一行\n第二行\n第三行',
    lines: [
      { text: '第一行', confidence: 96 },
      { text: '第二行', confidence: 52 },
      { text: '第三行', confidence: 69 },
      { text: '   ', confidence: 10 }
    ]
  };

  test('透传 tesseract.js 行级 confidence（0~100）并重排 1-based 行号', () => {
    const result = extractLineConfidences(sampleData, DEFAULT_OCR_THRESHOLD);
    expect(result.lines).toHaveLength(3);
    expect(result.lines.map(l => l.lineNumber)).toEqual([1, 2, 3]);
    expect(result.lines.map(l => l.confidence)).toEqual([96, 52, 69]);
    expect(result.lowConfidenceLineNumbers).toEqual([2, 3]);
  });

  test('置信度裁剪到 0~100 区间', () => {
    const result = extractLineConfidences({ lines: [{ text: 'a', confidence: 150 }, { text: 'b', confidence: -5 }] });
    expect(result.lines[0].confidence).toBe(100);
    expect(result.lines[1].confidence).toBe(0);
  });

  test('默认阈值 70，低置信度行判定纯函数', () => {
    expect(DEFAULT_OCR_THRESHOLD).toBe(70);
    const lines = [
      { lineNumber: 1, confidence: 70, text: '临界' },
      { lineNumber: 2, confidence: 69.9, text: '偏低' }
    ];
    expect(findLowConfidenceLines(lines).map(l => l.lineNumber)).toEqual([2]);
    expect(findLowConfidenceLines(lines, 80).map(l => l.lineNumber)).toEqual([1, 2]);
  });

  test('离线语言包管理：导入、列举与删除，缺包时给出离线提示', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v27ocr-'));
    try {
      const src = path.join(dir, 'chi_sim.traineddata');
      fs.writeFileSync(src, Buffer.alloc(2048, 1));
      expect(importOcrLanguage(dir, src)).toBe('chi_sim');
      expect(listOcrLanguages(dir).map(l => l.code)).toEqual(['chi_sim']);
      expect(() => assertOcrLanguagesAvailable(dir, 'chi_sim+eng')).toThrow(/eng\.traineddata/);
      const extraDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-v27ocr-extra-'));
      fs.writeFileSync(path.join(extraDir, 'eng.traineddata'), Buffer.alloc(2048, 1));
      try {
        expect(() => assertOcrLanguagesAvailable(dir, 'chi_sim+eng', extraDir)).not.toThrow();
      } finally {
        fs.rmSync(extraDir, { recursive: true, force: true });
      }

      deleteOcrLanguage(dir, 'chi_sim');
      expect(listOcrLanguages(dir)).toHaveLength(0);
      expect(() => importOcrLanguage(dir, path.join(dir, 'bad.txt'))).toThrow(/traineddata/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
