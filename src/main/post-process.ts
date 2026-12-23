/**
 * 轻量串联后处理（v2.2 阶段 3）：主转换后的合并 PDF / 打包 ZIP。
 * 均为纯 JS 离线实现，不做复杂节点图。
 */
import * as fs from 'fs';
import * as path from 'path';
import { mergePdfs } from '../converter/pdf-tools';

/** 多个均为 PDF 的输出合并为单个 PDF，输出到第一个文件所在目录 */
export async function mergeOutputsToSinglePdf(outputPaths: string[]): Promise<string> {
  const pdfs = outputPaths.filter(p => p.toLowerCase().endsWith('.pdf') && fs.existsSync(p));
  if (pdfs.length < 2) throw new Error('至少需要两个已生成的 PDF 文件才能合并');
  const first = pdfs[0];
  const out = path.join(path.dirname(first), `${path.basename(first, path.extname(first))}-merged.pdf`);
  await mergePdfs(pdfs, out);
  return out;
}

/** 将多个输出文件打包为单个 ZIP（复用 jszip） */
export async function packOutputsToZip(outputPaths: string[], zipPath: string): Promise<string> {
  const existing = outputPaths.filter(p => fs.existsSync(p) && fs.statSync(p).isFile());
  if (existing.length === 0) throw new Error('没有可打包的输出文件');
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const usedNames = new Set<string>();
  for (const filePath of existing) {
    let name = path.basename(filePath);
    let suffix = 1;
    while (usedNames.has(name)) {
      name = `${path.basename(filePath, path.extname(filePath))}_${suffix}${path.extname(filePath)}`;
      suffix += 1;
    }
    usedNames.add(name);
    zip.file(name, fs.readFileSync(filePath));
  }
  fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));
  return zipPath;
}
