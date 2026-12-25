/**
 * v4.9 阶段 1：PDF 双文档并排对照合成（Side-by-Side）。
 * 100% 离线、零新增依赖：复用 pdf-lib，将两份 PDF 按对应页码左右并排合成为单份横向对照 PDF。
 */
import * as fs from 'fs';
import * as path from 'path';

export interface PdfSideBySideOptions {
  leftPath: string;
  rightPath: string;
  outputPath: string;
  pageWidth?: number;
  pageHeight?: number;
  gap?: number;
  drawDivider?: boolean;
}

export interface PdfSideBySideResult {
  outputPath: string;
  leftPages: number;
  rightPages: number;
  outputPages: number;
}

/** 将两份 PDF 按页左右并排合成横向对照 PDF */
export async function mergePdfsSideBySide(options: PdfSideBySideOptions): Promise<PdfSideBySideResult> {
  const leftSrc = path.resolve(options.leftPath);
  const rightSrc = path.resolve(options.rightPath);
  const dst = path.resolve(options.outputPath);
  if (!fs.existsSync(leftSrc)) throw new Error(`找不到左侧 PDF：${leftSrc}`);
  if (!fs.existsSync(rightSrc)) throw new Error(`找不到右侧 PDF：${rightSrc}`);
  if (dst === leftSrc || dst === rightSrc) throw new Error('输出路径不能与源文件相同，已拒绝覆盖');

  const outW = Math.max(400, options.pageWidth || 841.89); // 默认 A4 横向
  const outH = Math.max(300, options.pageHeight || 595.28);
  const gap = Math.max(0, Math.min(80, options.gap ?? 16));
  const slotW = (outW - gap * 3) / 2;
  const slotH = outH - gap * 2;

  const { PDFDocument, rgb } = await import('pdf-lib');
  const leftDoc = await PDFDocument.load(fs.readFileSync(leftSrc), { ignoreEncryption: false });
  const rightDoc = await PDFDocument.load(fs.readFileSync(rightSrc), { ignoreEncryption: false });
  const outDoc = await PDFDocument.create();

  const leftCount = leftDoc.getPageCount();
  const rightCount = rightDoc.getPageCount();
  const total = Math.max(leftCount, rightCount);

  for (let i = 0; i < total; i += 1) {
    const page = outDoc.addPage([outW, outH]);
    if (i < leftCount && leftDoc.getPage(i).node.Contents()) {
      const [embeddedLeft] = await outDoc.embedPdf(leftDoc, [i]);
      const scale = Math.min(slotW / embeddedLeft.width, slotH / embeddedLeft.height);
      const w = embeddedLeft.width * scale;
      const h = embeddedLeft.height * scale;
      page.drawPage(embeddedLeft, {
        x: gap + (slotW - w) / 2,
        y: gap + (slotH - h) / 2,
        width: w,
        height: h
      });
    }
    if (i < rightCount && rightDoc.getPage(i).node.Contents()) {
      const [embeddedRight] = await outDoc.embedPdf(rightDoc, [i]);
      const scale = Math.min(slotW / embeddedRight.width, slotH / embeddedRight.height);
      const w = embeddedRight.width * scale;
      const h = embeddedRight.height * scale;
      page.drawPage(embeddedRight, {
        x: gap * 2 + slotW + (slotW - w) / 2,
        y: gap + (slotH - h) / 2,
        width: w,
        height: h
      });
    }
    if (options.drawDivider !== false) {
      const midX = outW / 2;
      page.drawLine({
        start: { x: midX, y: gap },
        end: { x: midX, y: outH - gap },
        thickness: 0.75,
        color: rgb(0.75, 0.78, 0.84)
      });
    }
  }

  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, await outDoc.save());

  return { outputPath: dst, leftPages: leftCount, rightPages: rightCount, outputPages: total };
}
