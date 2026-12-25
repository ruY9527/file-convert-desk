/**
 * v4.8 阶段 1：Office（.docx / .xlsx / .pptx）与 EPUB 隐藏元数据查看与隐私清空。
 * 100% 离线、零新增依赖：复用 jszip + XML 安全清洗，绝不覆盖源文件。
 */
import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';

export interface OfficeMetadataInfo {
  filePath: string;
  format: 'docx' | 'xlsx' | 'pptx' | 'epub';
  title?: string;
  subject?: string;
  creator?: string;
  lastModifiedBy?: string;
  keywords?: string;
  description?: string;
  company?: string;
  revision?: string;
  created?: string;
  modified?: string;
  populatedFields: string[];
}

export interface StripOfficeMetadataResult {
  inputPath: string;
  outputPath: string;
  format: 'docx' | 'xlsx' | 'pptx' | 'epub';
  removedFields: string[];
}

const SUPPORTED_FORMATS = new Map<string, OfficeMetadataInfo['format']>([
  ['.docx', 'docx'],
  ['.xlsx', 'xlsx'],
  ['.pptx', 'pptx'],
  ['.epub', 'epub']
]);

export function detectOfficeMetaFormat(filePath: string): OfficeMetadataInfo['format'] | null {
  return SUPPORTED_FORMATS.get(path.extname(filePath).toLowerCase()) || null;
}

function readTag(xml: string, tag: string): string | undefined {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'i');
  const m = xml.match(re);
  if (!m) return undefined;
  const val = m[1].replace(/<[^>]+>/g, '').trim();
  return val || undefined;
}

function clearTag(xml: string, tag: string): string {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(<${escaped}(?:\\s[^>]*)?>)[\\s\\S]*?(</${escaped}>)`, 'gi');
  return xml.replace(re, '$1$2');
}

function findOpfPath(zip: JSZip, containerXml: string): string {
  const m = containerXml.match(/full-path="([^"]+)"/i);
  const candidate = m ? m[1] : 'OEBPS/content.opf';
  return zip.file(candidate) ? candidate : (Object.keys(zip.files).find(k => k.toLowerCase().endsWith('.opf')) || candidate);
}

/** 读取 .docx / .xlsx / .pptx / .epub 隐藏元数据 */
export async function inspectOfficeMetadata(filePath: string): Promise<OfficeMetadataInfo> {
  const resolved = path.resolve(filePath);
  const format = detectOfficeMetaFormat(resolved);
  if (!format) throw new Error(`不支持的元数据检查格式：${path.extname(resolved)}`);
  if (!fs.existsSync(resolved)) throw new Error(`找不到文件：${resolved}`);

  const zip = await JSZip.loadAsync(fs.readFileSync(resolved));
  const info: OfficeMetadataInfo = {
    filePath: resolved,
    format,
    populatedFields: []
  };

  if (format === 'epub') {
    const containerEntry = zip.file('META-INF/container.xml');
    const containerXml = containerEntry ? await containerEntry.async('string') : '';
    const opfPath = findOpfPath(zip, containerXml);
    const opfEntry = zip.file(opfPath);
    if (opfEntry) {
      const opf = await opfEntry.async('string');
      info.title = readTag(opf, 'dc:title');
      info.creator = readTag(opf, 'dc:creator');
      info.subject = readTag(opf, 'dc:subject');
      info.description = readTag(opf, 'dc:description');
      info.company = readTag(opf, 'dc:publisher');
      info.modified = readTag(opf, 'dc:date');
    }
  } else {
    const coreEntry = zip.file('docProps/core.xml');
    if (coreEntry) {
      const core = await coreEntry.async('string');
      info.title = readTag(core, 'dc:title');
      info.subject = readTag(core, 'dc:subject');
      info.creator = readTag(core, 'dc:creator');
      info.lastModifiedBy = readTag(core, 'cp:lastModifiedBy');
      info.keywords = readTag(core, 'cp:keywords');
      info.description = readTag(core, 'dc:description');
      info.revision = readTag(core, 'cp:revision');
      info.created = readTag(core, 'dcterms:created');
      info.modified = readTag(core, 'dcterms:modified');
    }
    const appEntry = zip.file('docProps/app.xml');
    if (appEntry) {
      const appXml = await appEntry.async('string');
      info.company = readTag(appXml, 'Company') || readTag(appXml, 'Manager');
    }
  }

  for (const key of ['title', 'subject', 'creator', 'lastModifiedBy', 'keywords', 'description', 'company', 'revision'] as const) {
    if (info[key]) info.populatedFields.push(key);
  }
  return info;
}

/**
 * 清空 .docx / .xlsx / .pptx / .epub 隐藏元数据并写出独立隐私副本（拒绝覆盖源文件）。
 */
export async function stripOfficeMetadata(
  inputPath: string,
  outputPath: string
): Promise<StripOfficeMetadataResult> {
  const src = path.resolve(inputPath);
  const dst = path.resolve(outputPath);
  const format = detectOfficeMetaFormat(src);
  if (!format) throw new Error(`不支持的元数据清理格式：${path.extname(src)}`);
  if (src === dst) throw new Error('输出路径不能与源文件相同，已拒绝覆盖原文件');
  if (!fs.existsSync(src)) throw new Error(`找不到文件：${src}`);

  const before = await inspectOfficeMetadata(src);
  const zip = await JSZip.loadAsync(fs.readFileSync(src));

  if (format === 'epub') {
    const containerEntry = zip.file('META-INF/container.xml');
    const containerXml = containerEntry ? await containerEntry.async('string') : '';
    const opfPath = findOpfPath(zip, containerXml);
    const opfEntry = zip.file(opfPath);
    if (opfEntry) {
      let opf = await opfEntry.async('string');
      for (const tag of ['dc:creator', 'dc:subject', 'dc:description', 'dc:publisher', 'dc:contributor']) {
        opf = clearTag(opf, tag);
      }
      zip.file(opfPath, opf);
    }
  } else {
    const coreEntry = zip.file('docProps/core.xml');
    if (coreEntry) {
      let core = await coreEntry.async('string');
      for (const tag of ['dc:title', 'dc:subject', 'dc:creator', 'cp:lastModifiedBy', 'cp:keywords', 'dc:description', 'cp:revision', 'dcterms:created', 'dcterms:modified']) {
        core = clearTag(core, tag);
      }
      zip.file('docProps/core.xml', core);
    }
    const appEntry = zip.file('docProps/app.xml');
    if (appEntry) {
      let appXml = await appEntry.async('string');
      for (const tag of ['Company', 'Manager', 'Application', 'AppVersion', 'TotalTime']) {
        appXml = clearTag(appXml, tag);
      }
      zip.file('docProps/app.xml', appXml);
    }
  }

  const outBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, outBuf);

  return {
    inputPath: src,
    outputPath: dst,
    format,
    removedFields: before.populatedFields
  };
}
