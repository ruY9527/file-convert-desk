import { FileFormat, FileInfo, createFileInfo } from '../../types';

/** 兜底输出格式（能力表未加载前的浏览器端默认集） */
export const SUPPORTED_FORMATS: FileFormat[] = ['pdf', 'docx', 'md', 'html', 'txt'];

/** 由主进程 down 发的能力表，加载后动态驱动前端下拉框 */
let capabilityTable: Partial<Record<FileFormat, FileFormat[]>> | null = null;
let outputFormats: FileFormat[] = SUPPORTED_FORMATS;

export function setCapabilityTable(table: Partial<Record<FileFormat, FileFormat[]>>): void {
  capabilityTable = table;
  const union = new Set<FileFormat>();
  Object.values(table).forEach(list => list?.forEach(format => union.add(format)));
  outputFormats = union.size > 0 ? Array.from(union) : SUPPORTED_FORMATS;
}

export function getCapabilityOutputFormats(): FileFormat[] {
  return outputFormats;
}
export const ACCEPT_EXTENSIONS = '.pdf,.docx,.md,.markdown,.html,.htm,.txt,.rtf,.png,.jpg,.jpeg,.webp,.svg,.bmp,.xlsx,.csv,.tsv,.pptx,.epub,.eml,.srt,.vtt,.opml,.ics,.vcf,.odt,.ods,.odp,.json,.yaml,.yml,.xml';
export const UNSUPPORTED_DOC_MESSAGE = '暂不支持旧版 .doc 二进制格式，请先用 Word/WPS 另存为 .docx 后再转换';

export const FORMAT_NAMES: Record<FileFormat, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  md: 'Markdown',
  html: 'HTML',
  txt: 'TXT',
  rtf: 'RTF',
  png: 'PNG',
  jpg: 'JPG',
  webp: 'WebP',
  svg: 'SVG',
  bmp: 'BMP',
  xlsx: 'Excel',
  csv: 'CSV',
  tsv: 'TSV',
  pptx: 'PPTX',
  epub: 'EPUB',
  eml: 'EML',
  // v3.1 新格式
  srt: 'SRT 字幕',
  vtt: 'VTT 字幕',
  opml: 'OPML 大纲',
  ics: 'ICS 日历',
  vcf: 'VCF 名片',
  odt: 'ODT 文档',
  ods: 'ODS 表格',
  odp: 'ODP 演示',
  json: 'JSON',
  yaml: 'YAML',
  xml: 'XML'
};

export function getFileFormat(filename: string): FileFormat {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const formatMap: Record<string, FileFormat> = {
    pdf: 'pdf',
    docx: 'docx',
    md: 'md',
    markdown: 'md',
    html: 'html',
    htm: 'html',
    txt: 'txt',
    rtf: 'rtf',
    png: 'png',
    jpg: 'jpg',
    jpeg: 'jpg',
    webp: 'webp',
    svg: 'svg',
    bmp: 'bmp',
    xlsx: 'xlsx',
    csv: 'csv',
    tsv: 'tsv',
    pptx: 'pptx',
    epub: 'epub',
    eml: 'eml',
    srt: 'srt',
    vtt: 'vtt',
    opml: 'opml',
    ics: 'ics',
    vcf: 'vcf',
    odt: 'odt',
    ods: 'ods',
    odp: 'odp',
    json: 'json',
    yaml: 'yaml',
    yml: 'yaml',
    xml: 'xml'
  };
  return formatMap[ext] || 'txt';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 精确到 0.01 MB 的体积格式化（PDF 工具箱、体检报告、首页共用） */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isUnsupportedDoc(filename: string): boolean {
  return /\.doc$/i.test(filename);
}

export function createBrowserFileInfo(file: File): FileInfo {
  return createFileInfo(file.name, file.name, getFileFormat(file.name), file.size);
}

/** 将 Electron 路径列表批量转换为 FileInfo，返回无法读取的路径 */
export async function pathsToFileInfos(paths: string[]): Promise<{ infos: FileInfo[]; skipped: string[] }> {
  const infos: FileInfo[] = [];
  const skipped: string[] = [];
  for (const filePath of paths) {
    if (isUnsupportedDoc(filePath)) {
      skipped.push(filePath);
      continue;
    }
    try {
      infos.push(await window.electronAPI!.getFileInfo(filePath));
    } catch {
      skipped.push(filePath);
    }
  }
  return { infos, skipped };
}

/** 浏览器端递归读取拖入的目录（受浏览器安全限制，仅能读取用户主动拖入的内容） */
export async function collectFilesFromEntries(entries: FileSystemEntry[]): Promise<File[]> {
  const collect = async (entry: FileSystemEntry): Promise<File[]> => {
    if (entry.isFile) {
      return [await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject))];
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const found: File[] = [];
      for (;;) {
        const children = await new Promise<FileSystemEntry[]>(resolve => reader.readEntries(resolve));
        if (children.length === 0) break;
        for (const child of children) {
          found.push(...await collect(child));
          if (found.length >= 500) return found;
        }
      }
      return found;
    }
    return [];
  };

  const groups = await Promise.all(entries.map(collect));
  return groups.flat();
}

/** 智能推荐：每种源格式最合适的目标格式 */
export const RECOMMENDED_FORMAT: Record<FileFormat, FileFormat> = {
  pdf: 'docx',
  docx: 'pdf',
  md: 'pdf',
  html: 'md',
  txt: 'docx',
  rtf: 'docx',
  png: 'jpg',
  jpg: 'webp',
  webp: 'png',
  svg: 'png',
  bmp: 'png',
  xlsx: 'pdf',
  csv: 'xlsx',
  tsv: 'csv',
  pptx: 'pdf',
  epub: 'pdf',
  eml: 'pdf',
  // v3.1 新格式
  srt: 'vtt',
  vtt: 'srt',
  opml: 'md',
  ics: 'csv',
  vcf: 'csv',
  odt: 'docx',
  ods: 'xlsx',
  odp: 'pdf',
  json: 'yaml',
  yaml: 'json',
  xml: 'json'
};

/** 可选目标格式：优先使用主进程能力表，过滤掉源格式自身，避免同格式覆盖 */
export function availableTargets(source: FileFormat): FileFormat[] {
  const list = capabilityTable?.[source] || SUPPORTED_FORMATS;
  return list.filter(format => format !== source);
}

/** 默认目标格式：与源格式相同时改用智能推荐 */
export function defaultTargetFormat(source: FileFormat, preferred: FileFormat): FileFormat {
  return source === preferred ? RECOMMENDED_FORMAT[source] : preferred;
}
