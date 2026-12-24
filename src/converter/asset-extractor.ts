/**
 * v3.4 阶段 4：文档内嵌图片一键提取。
 * 支持 DOCX（word/media/*）、PPTX（ppt/media/*）、EPUB（图片清单）与 PDF（嵌入图像 XObject）。
 * 安全红线：
 * - 所有提取文件名经路径安全清洗，输出路径强制限制在目标目录内；
 * - 按内容 SHA-256 去重，同名不同内容自动追加序号；
 * - 数量与总体积上限保护，防止恶意压缩包/超大文档拖垮内存。
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

export const MAX_ASSET_COUNT = 500;
export const MAX_ASSET_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_INPUT_BYTES = 300 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.tif', '.tiff'
]);

export interface ExtractedAsset {
  name: string;
  source: string;
  size: number;
  sha256: string;
}

export interface ExtractAssetsOptions {
  inputPath: string;
  /** 输出到指定文件夹（与 zipPath 二选一，均未提供时默认输出到源文件旁 <stem>_assets/） */
  outputDir?: string;
  /** 打包为单个 .zip 文件（优先于 outputDir） */
  zipPath?: string;
}

export interface ExtractAssetsResult {
  inputPath: string;
  outputPath: string;
  zipped: boolean;
  assets: ExtractedAsset[];
  duplicates: number;
  skipped: number;
  warnings: string[];
}

interface RawAsset {
  source: string;
  name: string;
  data: Buffer;
}

/** 纯函数：清洗提取文件名，剔除路径分隔符、控制字符与上跳序列 */
export function sanitizeAssetFileName(rawName: string, fallback = 'image'): string {
  const base = path.basename(String(rawName || '').replace(/\\/g, '/')).trim();
  let cleaned = base
    .replace(/[\x00-\x1f<>:"|?*]/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '');
  if (!cleaned) cleaned = fallback;
  const ext = path.extname(cleaned);
  let stem = cleaned.slice(0, cleaned.length - ext.length) || fallback;
  const safeExt = ext.replace(/[^A-Za-z0-9.]/g, '').slice(0, 12);
  if (stem.length > 100) stem = stem.slice(0, 100);
  return `${stem}${safeExt}`;
}

function uniqueAssetName(baseName: string, used: Set<string>): string {
  const ext = path.extname(baseName);
  const stem = baseName.slice(0, baseName.length - ext.length) || 'image';
  let candidate = `${stem}${ext}`;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${stem}-${counter}${ext}`;
    counter += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/* ========== 轻量 PNG 编码（用于 PDF FlateDecode 原始像素重建） ========== */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

/** 将 8-bit 灰度/RGB 原始像素编码为标准 PNG（零第三方依赖） */
export function encodeRawPng(
  width: number,
  height: number,
  channels: 1 | 3,
  pixels: Buffer
): Buffer {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('图像尺寸无效');
  }
  if (pixels.length !== width * height * channels) throw new Error('图像像素数据长度不匹配');
  const rowBytes = width * channels;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const dst = y * (rowBytes + 1);
    raw[dst] = 0; // filter: None
    pixels.copy(raw, dst + 1, y * rowBytes, (y + 1) * rowBytes);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 1 ? 0 : 2; // color type: grayscale / truecolor
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

/* ========== DOCX / PPTX / EPUB（jszip 容器） ========== */

interface ZipEntryLike {
  name: string;
  dir: boolean;
  unsafeOriginalName?: string;
  async(type: 'nodebuffer'): Promise<Buffer>;
}

async function extractFromContainer(
  inputPath: string,
  ext: '.docx' | '.pptx' | '.epub',
  warnings: string[]
): Promise<{ assets: RawAsset[]; skipped: number }> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(fs.readFileSync(inputPath));
  const entries = Object.values(zip.files) as ZipEntryLike[];
  const assets: RawAsset[] = [];
  let totalBytes = 0;
  let skipped = 0;

  for (const entry of entries) {
    if (entry.dir) continue;
    const rawName = (entry.unsafeOriginalName || entry.name || '').replace(/\\/g, '/');
    if (rawName.startsWith('/') || /^[A-Za-z]:/.test(rawName) || rawName.split('/').includes('..')) {
      skipped += 1;
      continue;
    }
    if (rawName.startsWith('__MACOSX/') || path.posix.basename(rawName).startsWith('.')) continue;
    const extName = path.posix.extname(rawName).toLowerCase();
    let included = false;
    if (ext === '.docx') included = rawName.startsWith('word/media/');
    else if (ext === '.pptx') included = rawName.startsWith('ppt/media/');
    else if (ext === '.epub') included = IMAGE_EXTENSIONS.has(extName) && !rawName.startsWith('META-INF/');
    if (!included) continue;
    if (!IMAGE_EXTENSIONS.has(extName)) {
      skipped += 1;
      continue;
    }
    if (assets.length >= MAX_ASSET_COUNT) {
      warnings.push(`内嵌图片数量超过上限 ${MAX_ASSET_COUNT}，已截断`);
      break;
    }
    const data = Buffer.from(await entry.async('nodebuffer'));
    totalBytes += data.length;
    if (totalBytes > MAX_ASSET_TOTAL_BYTES) {
      warnings.push('内嵌图片总体积超过 200MB 上限，已截断');
      break;
    }
    assets.push({
      source: `${ext.slice(1)}:${rawName}`,
      name: path.posix.basename(rawName),
      data
    });
  }
  return { assets, skipped };
}

/* ========== PDF（枚举 Image XObject） ========== */

function pdfNameString(value: unknown): string {
  if (!value) return '';
  const obj = value as { decodeText?: () => string; asString?: () => string; toString?: () => string };
  try {
    if (typeof obj.decodeText === 'function') return obj.decodeText().replace(/^\//, '');
    if (typeof obj.asString === 'function') return String(obj.asString()).replace(/^\//, '');
    return String(value).replace(/^\//, '');
  } catch {
    return '';
  }
}

function pdfNumberValue(value: unknown): number | undefined {
  if (!value) return undefined;
  const obj = value as { asNumber?: () => number };
  try {
    if (typeof obj.asNumber === 'function') {
      const n = obj.asNumber();
      return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
    }
  } catch { /* 忽略 */ }
  return undefined;
}

async function extractFromPdf(
  inputPath: string,
  warnings: string[]
): Promise<{ assets: RawAsset[]; skipped: number }> {
  const { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } = await import('pdf-lib');
  let doc;
  try {
    doc = await PDFDocument.load(fs.readFileSync(inputPath), { ignoreEncryption: true });
  } catch {
    throw new Error('PDF 无法解析，可能已损坏');
  }
  const assets: RawAsset[] = [];
  let totalBytes = 0;
  let skipped = 0;
  let imageIndex = 0;
  let warnedFilter = false;

  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const dict = obj.dict;
    const subtypeName = pdfNameString(dict.get(PDFName.of('Subtype')));
    if (subtypeName !== 'Image') continue;
    imageIndex += 1;
    if (assets.length >= MAX_ASSET_COUNT) {
      warnings.push(`内嵌图片数量超过上限 ${MAX_ASSET_COUNT}，已截断`);
      break;
    }

    const filters: string[] = [];
    const filterObj = dict.get(PDFName.of('Filter'));
    if (filterObj) {
      const filterArray = filterObj as { size?: () => number; lookup?: (index: number) => unknown };
      if (typeof filterArray.size === 'function' && typeof filterArray.lookup === 'function') {
        for (let i = 0; i < filterArray.size(); i += 1) {
          filters.push(pdfNameString(filterArray.lookup(i)));
        }
      } else {
        filters.push(pdfNameString(filterObj));
      }
    }

    let data: Buffer | null = null;
    let ext = 'png';
    try {
      if (filters.length === 1 && filters[0] === 'DCTDecode') {
        data = Buffer.from(obj.contents);
        ext = 'jpg';
      } else if (filters.length === 1 && filters[0] === 'JPXDecode') {
        data = Buffer.from(obj.contents);
        ext = 'jp2';
      } else if (filters.length === 0 || (filters.length === 1 && filters[0] === 'FlateDecode')) {
        const width = pdfNumberValue(dict.get(PDFName.of('Width'))) || 0;
        const height = pdfNumberValue(dict.get(PDFName.of('Height'))) || 0;
        const bpc = pdfNumberValue(dict.get(PDFName.of('BitsPerComponent'))) ?? 8;
        const decodeParms = dict.get(PDFName.of('DecodeParms'));
        let predictor = 1;
        if (decodeParms) {
          const parms = decodeParms as { get?: (key: unknown) => unknown; lookup?: (key: unknown) => unknown };
          const rawPredictor = typeof parms.get === 'function'
            ? parms.get(PDFName.of('Predictor'))
            : undefined;
          predictor = pdfNumberValue(rawPredictor) ?? 1;
        }
        const colorSpaceObj = dict.get(PDFName.of('ColorSpace'));
        const colorSpaceName = pdfNameString(colorSpaceObj);
        const channels = colorSpaceName === 'DeviceGray' ? 1 : colorSpaceName === 'DeviceRGB' ? 3 : 0;
        if (bpc === 8 && predictor <= 1 && channels > 0 && width > 0 && height > 0) {
          const decoded = filters.length === 1
            ? Buffer.from(decodePDFRawStream(obj).decode())
            : Buffer.from(obj.contents);
          if (decoded.length >= width * height * channels) {
            data = encodeRawPng(width, height, channels as 1 | 3,
              decoded.subarray(0, width * height * channels));
            ext = 'png';
          }
        }
      } else if (!warnedFilter) {
        warnedFilter = true;
        warnings.push(`部分 PDF 图像使用暂不支持的编码（${filters.join('+') || '未知'}），已跳过`);
      }
    } catch {
      data = null;
    }

    if (!data || data.length === 0) {
      skipped += 1;
      continue;
    }
    totalBytes += data.length;
    if (totalBytes > MAX_ASSET_TOTAL_BYTES) {
      warnings.push('内嵌图片总体积超过 200MB 上限，已截断');
      break;
    }
    assets.push({
      source: `pdf:image-${imageIndex}`,
      name: `pdf-image-${String(imageIndex).padStart(3, '0')}.${ext}`,
      data
    });
  }
  return { assets, skipped };
}

/**
 * 从 DOCX / PPTX / EPUB / PDF 提取内嵌图片。
 * 支持按 SHA-256 去重、输出文件夹或打包 .zip。
 */
export async function extractEmbeddedAssets(
  options: ExtractAssetsOptions
): Promise<ExtractAssetsResult> {
  if (!options || !options.inputPath) throw new Error('缺少要提取图片的文档路径');
  const inputPath = options.inputPath;
  if (!fs.existsSync(inputPath)) throw new Error('找不到要提取图片的文档');
  const stat = fs.statSync(inputPath);
  if (!stat.isFile()) throw new Error('请选择文档文件');
  if (stat.size > MAX_INPUT_BYTES) throw new Error('文档超过 300MB 上限，暂不支持提取');
  const ext = path.extname(inputPath).toLowerCase();
  if (!['.docx', '.pptx', '.epub', '.pdf'].includes(ext)) {
    throw new Error('仅支持从 DOCX / PPTX / EPUB / PDF 提取内嵌图片');
  }

  const warnings: string[] = [];
  let rawAssets: RawAsset[] = [];
  let skipped = 0;
  if (ext === '.pdf') {
    const result = await extractFromPdf(inputPath, warnings);
    rawAssets = result.assets;
    skipped = result.skipped;
  } else {
    const result = await extractFromContainer(inputPath, ext as '.docx' | '.pptx' | '.epub', warnings);
    rawAssets = result.assets;
    skipped = result.skipped;
  }

  // SHA-256 去重 + 安全文件名分配
  const seenHashes = new Set<string>();
  const usedNames = new Set<string>();
  const pending: { name: string; data: Buffer }[] = [];
  const assets: ExtractedAsset[] = [];
  let duplicates = 0;
  for (const raw of rawAssets) {
    const sha256 = crypto.createHash('sha256').update(raw.data).digest('hex');
    if (seenHashes.has(sha256)) {
      duplicates += 1;
      continue;
    }
    seenHashes.add(sha256);
    const safeName = uniqueAssetName(sanitizeAssetFileName(raw.name), usedNames);
    pending.push({ name: safeName, data: raw.data });
    assets.push({ name: safeName, source: raw.source, size: raw.data.length, sha256 });
  }
  if (rawAssets.length === 0) warnings.push('未在文档中找到内嵌图片');

  const zipped = Boolean(options.zipPath);
  const outputPath = zipped
    ? path.resolve(options.zipPath as string)
    : options.outputDir
      ? path.resolve(options.outputDir)
      : path.join(
        path.dirname(path.resolve(inputPath)),
        `${path.basename(inputPath, path.extname(inputPath))}_assets`
      );

  if (pending.length > 0) {
    if (zipped) {
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      for (const item of pending) zip.file(item.name, item.data);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    } else {
      fs.mkdirSync(outputPath, { recursive: true });
      const root = outputPath + path.sep;
      for (const item of pending) {
        const dest = path.resolve(outputPath, item.name);
        if (!dest.startsWith(root)) throw new Error(`提取文件名不安全：${item.name}`);
        fs.writeFileSync(dest, item.data);
      }
    }
  }

  return {
    inputPath,
    outputPath,
    zipped,
    assets,
    duplicates,
    skipped,
    warnings
  };
}
