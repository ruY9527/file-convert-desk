/**
 * 矢量与图片格式互转（v3.1 阶段 1）：
 * - .svg 安全清洗后光栅化导出 PNG / JPG / WebP / BMP（1x~4x 缩放、透明转白底）或矢量 PDF
 * - PNG ↔ JPG ↔ WebP ↔ BMP 互转（复用 @napi-rs/canvas，BMP 纯 JS 编解码，零新依赖）
 */
import { ConversionOptions, PdfHtmlOutput } from '../types';
import { UserFacingError } from './errors';
import { buildPdfHtml } from './pdf-styles';
import { computeImagePlacement } from './image-to-pdf';

export type RasterFormat = 'png' | 'jpg' | 'webp' | 'bmp';

/** 清洗 SVG：移除脚本、危险标签、事件属性与外链，防 XSS / SSRF / XXE */
export function sanitizeSvg(svg: string): string {
  const dangerousTags = '(?:script|foreignObject|iframe|object|embed|audio|video|handler|animate|set|animateMotion|animateTransform)';
  return svg
    .replace(/<!DOCTYPE\s+[^[>]*\[[\s\S]*?\]>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!ENTITY[^>]*>/gi, '')
    .replace(/<\?xml-stylesheet[\s\S]*?\?>/gi, '')
    .replace(/<\?xml[^>]*\?>/gi, '')
    .replace(new RegExp(`<(${dangerousTags})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi'), '')
    .replace(new RegExp(`<(${dangerousTags})\\b[^>]*\\/?>`, 'gi'), '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:(?:xlink:)?href|src)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, (attr) => {
      const quoted = attr.match(/=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/);
      const value = (quoted?.[1] ?? quoted?.[2] ?? quoted?.[3] ?? '').replace(/[\u0000-\u0020]/g, '').toLowerCase();
      // 仅允许内部片段引用 #id 与内联 base64 位图；拒绝 http(s)、javascript、file、data:text/html 等
      if (value.startsWith('#') || /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/.test(value)) {
        return attr;
      }
      return '';
    })
    .replace(/url\(\s*['"]?\s*(?:https?:|javascript:|vbscript:|file:|data\s*:\s*text\/html)[^)]*\)/gi, 'url(#)')
    .replace(/@import[^;]*;/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_, css: string) =>
      `<style>${css.replace(/@import[^;]*;/gi, '').replace(/url\(\s*['"]?\s*(?:https?:|javascript:|file:)[^)]*\)/gi, 'url(#)')}</style>`);
}

/** 从 SVG 文本中读取逻辑宽高（优先 viewBox，其次 width/height） */
export function readSvgDimensions(svg: string): { width: number; height: number } | null {
  const viewBox = svg.match(/\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  if (viewBox) {
    const width = Number(viewBox[1]);
    const height = Number(viewBox[2]);
    if (width > 0 && height > 0) return { width, height };
  }
  const widthAttr = svg.match(/\bwidth\s*=\s*["']\s*([\d.]+)\s*(?:px)?\s*["']/i);
  const heightAttr = svg.match(/\bheight\s*=\s*["']\s*([\d.]+)\s*(?:px)?\s*["']/i);
  if (widthAttr && heightAttr) {
    const width = Number(widthAttr[1]);
    const height = Number(heightAttr[1]);
    if (width > 0 && height > 0) return { width, height };
  }
  return null;
}

/** 解码未压缩 24/32 位 BMP 为 RGBA 像素 */
export function decodeBmp(raw: Buffer): { width: number; height: number; rgba: Uint8ClampedArray } {
  if (raw.length < 54 || raw.toString('ascii', 0, 2) !== 'BM') {
    throw new UserFacingError('无法读取 BMP 文件：文件头无效');
  }
  const pixelOffset = raw.readUInt32LE(10);
  const headerSize = raw.readUInt32LE(14);
  if (headerSize < 40) throw new UserFacingError('无法读取 BMP 文件：不支持的信息头');
  const width = raw.readInt32LE(18);
  const signedHeight = raw.readInt32LE(22);
  const height = Math.abs(signedHeight);
  const bpp = raw.readUInt16LE(28);
  const compression = raw.readUInt32LE(30);
  if (width <= 0 || height <= 0 || width > 16384 || height > 16384) {
    throw new UserFacingError('无法读取 BMP 文件：尺寸超出安全范围');
  }
  if (compression !== 0 || (bpp !== 24 && bpp !== 32)) {
    throw new UserFacingError('仅支持未压缩的 24 / 32 位 BMP 图片');
  }
  const rowSize = Math.floor((bpp * width + 31) / 32) * 4;
  if (pixelOffset + rowSize * height > raw.length) {
    throw new UserFacingError('BMP 文件数据不完整');
  }
  const topDown = signedHeight < 0;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const srcRow = (topDown ? y : height - 1 - y) * rowSize;
    for (let x = 0; x < width; x += 1) {
      const src = pixelOffset + srcRow + x * (bpp / 8);
      const dst = (y * width + x) * 4;
      rgba[dst] = raw[src + 2];
      rgba[dst + 1] = raw[src + 1];
      rgba[dst + 2] = raw[src];
      rgba[dst + 3] = 255;
    }
  }
  return { width, height, rgba };
}

/** 将 RGBA 像素编码为 24 位 BGR BMP（4 字节行对齐） */
export function encodeBmp(rgba: Uint8ClampedArray, width: number, height: number): Buffer {
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelBytes = rowSize * height;
  const buffer = Buffer.alloc(54 + pixelBytes);
  buffer.write('BM', 0, 'ascii');
  buffer.writeUInt32LE(54 + pixelBytes, 2);
  buffer.writeUInt32LE(54, 10);
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(24, 28);
  buffer.writeUInt32LE(0, 30);
  buffer.writeUInt32LE(pixelBytes, 34);
  buffer.writeInt32LE(2835, 38);
  buffer.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x += 1) {
      const src = (y * width + x) * 4;
      const dst = 54 + rowOffset + x * 3;
      buffer[dst] = rgba[src + 2];
      buffer[dst + 1] = rgba[src + 1];
      buffer[dst + 2] = rgba[src];
    }
  }
  return buffer;
}

function clamp(value: number | undefined, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

async function encodeCanvas(
  canvas: any,
  target: RasterFormat,
  quality: number
): Promise<Buffer> {
  switch (target) {
    case 'png': return canvas.toBuffer('image/png') as Buffer;
    case 'jpg': return canvas.toBuffer('image/jpeg', quality) as Buffer;
    case 'webp': return canvas.toBuffer('image/webp', quality) as Buffer;
    case 'bmp': {
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data as Uint8ClampedArray;
      return encodeBmp(data, canvas.width, canvas.height);
    }
  }
}

/** 将 PNG / JPG / WebP 流直接编码成单页 PDF Buffer（不落临时文件） */
async function imageBytesToPdf(
  bytes: Uint8Array,
  kind: 'png' | 'jpg',
  width: number,
  height: number
): Promise<Buffer> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const placement = computeImagePlacement(width, height, { pageMode: 'fit-image', margin: 'none', autoRotate: true });
  const page = doc.addPage([placement.pageWidth, placement.pageHeight]);
  const embedded = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  page.drawImage(embedded, {
    x: placement.x,
    y: placement.y,
    width: placement.drawWidth,
    height: placement.drawHeight
  });
  return Buffer.from(await doc.save());
}

export class ImageConverter {
  /** 转换 SVG / PNG / JPG / WebP / BMP 到目标格式 */
  async convert(
    inputPath: string,
    source: 'svg' | RasterFormat,
    target: string,
    options: ConversionOptions
  ): Promise<Buffer | PdfHtmlOutput> {
    const fs = await import('fs');
    const raw = fs.readFileSync(inputPath);
    const quality = Math.round(clamp(options.imageQuality, 60, 100, 85));
    const whiteBackground = options.imageWhiteBackground !== false;
    const maxWidth = Math.floor(clamp(options.imageMaxWidth, 1, 16384, 0));

    if (source === 'svg') {
      const cleanSvg = sanitizeSvg(raw.toString('utf-8'));
      if (!/<svg\b/i.test(cleanSvg)) throw new UserFacingError('SVG 文件内容无效');
      if (target === 'pdf') {
        // 保留矢量：由隐藏 Chromium printToPDF 渲染，SVG 已严格清洗
        const body = `<div class="svg-vector">${cleanSvg}</div>`;
        return {
          kind: 'pdf-html',
          html: buildPdfHtml(body, options, '.svg-vector svg { max-width: 100%; height: auto; }'),
          options
        };
      }
      if (!['png', 'jpg', 'webp', 'bmp'].includes(target)) {
        throw new Error(`暂不支持将 SVG 转换为 ${target}`);
      }
      const canvas = await import('@napi-rs/canvas');
      const img = await canvas.loadImage(Buffer.from(cleanSvg, 'utf-8'));
      const dims = readSvgDimensions(cleanSvg) || { width: img.width, height: img.height };
      const scale = clamp(options.svgScale, 1, 4, 2);
      let outW = Math.max(1, Math.round(dims.width * scale));
      let outH = Math.max(1, Math.round(dims.height * scale));
      if (maxWidth > 0 && outW > maxWidth) {
        const ratio = maxWidth / outW;
        outW = maxWidth;
        outH = Math.max(1, Math.round(outH * ratio));
      }
      const surface = canvas.createCanvas(outW, outH);
      const ctx = surface.getContext('2d');
      if (whiteBackground || target === 'jpg' || target === 'bmp') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, outW, outH);
      }
      ctx.drawImage(img, 0, 0, outW, outH);
      return await encodeCanvas(surface, target as RasterFormat, quality);
    }

    // 若目标与源完全相同且无缩放要求，直接透传字节，避免有损重编码
    if (source === target && maxWidth === 0) return raw;

    const canvas = await import('@napi-rs/canvas');
    let img: any;
    let srcRgba: Uint8ClampedArray | null = null;
    if (source === 'bmp') {
      const decoded = decodeBmp(raw);
      const src = canvas.createCanvas(decoded.width, decoded.height);
      src.getContext('2d').putImageData(new canvas.ImageData(decoded.rgba, decoded.width, decoded.height), 0, 0);
      img = src;
      srcRgba = decoded.rgba;
    } else {
      img = await canvas.loadImage(raw);
    }
    const width = Number(img.width);
    const height = Number(img.height);
    if (!width || !height) throw new UserFacingError('图片已损坏或无法读取');

    let outW = width;
    let outH = height;
    if (maxWidth > 0 && width > maxWidth) {
      const ratio = maxWidth / width;
      outW = maxWidth;
      outH = Math.max(1, Math.round(height * ratio));
    }

    if (target === 'pdf') {
      let bytes: Uint8Array;
      let kind: 'png' | 'jpg';
      if (source === 'png' && outW === width) {
        bytes = new Uint8Array(raw);
        kind = 'png';
      } else if ((source === 'jpg' || source === 'bmp') && outW === width) {
        // bmp 先重新编码为 JPEG；jpg 直接嵌入
        const surface = canvas.createCanvas(outW, outH);
        const ctx = surface.getContext('2d');
        if (whiteBackground) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, outW, outH);
        }
        ctx.drawImage(img, 0, 0, outW, outH);
        bytes = new Uint8Array(surface.toBuffer('image/jpeg', quality) as Buffer);
        kind = 'jpg';
      } else {
        const surface = canvas.createCanvas(outW, outH);
        const ctx = surface.getContext('2d');
        if (whiteBackground) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, outW, outH);
        }
        ctx.drawImage(img, 0, 0, outW, outH);
        bytes = new Uint8Array(surface.toBuffer('image/png') as Buffer);
        kind = 'png';
      }
      return await imageBytesToPdf(bytes, kind, outW, outH);
    }

    if (!['png', 'jpg', 'webp', 'bmp'].includes(target)) {
      throw new Error(`暂不支持将图片转换为 ${target}`);
    }
    // 目标即源且未缩放时已在上文透传；此处仅需处理真实转码
    if (source === 'bmp' && target === 'bmp' && outW === width && srcRgba) {
      return encodeBmp(srcRgba, width, height);
    }
    const surface = canvas.createCanvas(outW, outH);
    const ctx = surface.getContext('2d');
    if (whiteBackground || target === 'jpg' || target === 'bmp') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);
    }
    ctx.drawImage(img, 0, 0, outW, outH);
    return await encodeCanvas(surface, target as RasterFormat, quality);
  }
}
