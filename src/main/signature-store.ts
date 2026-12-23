/**
 * 本地手写签名 / 透明 PNG 印章库（v2.5 阶段 3）
 * 持久化到 userData/signatures/，完全离线；仅保存图像，不提供 CA 数字证书能力。
 */
import * as fs from 'fs';
import * as path from 'path';

export interface SignatureItem {
  id: string;
  name: string;
  dataUrl: string;
}

interface SignatureIndex {
  [id: string]: string;
}

const MAX_PNG_BYTES = 2 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function getSignaturesDir(userDataDir: string): string {
  return path.join(userDataDir, 'signatures');
}

function getIndexPath(userDataDir: string): string {
  return path.join(getSignaturesDir(userDataDir), 'index.json');
}

function readIndex(userDataDir: string): SignatureIndex {
  try {
    const raw = JSON.parse(fs.readFileSync(getIndexPath(userDataDir), 'utf-8'));
    return raw && typeof raw === 'object' ? raw as SignatureIndex : {};
  } catch {
    return {};
  }
}

function writeIndex(userDataDir: string, index: SignatureIndex): void {
  fs.mkdirSync(getSignaturesDir(userDataDir), { recursive: true });
  fs.writeFileSync(getIndexPath(userDataDir), JSON.stringify(index, null, 2), 'utf-8');
}

function sanitizeName(name: string): string {
  const cleaned = (name || '未命名签名').replace(/[\\/:*?"<>|\r\n]/g, '_').trim();
  return (cleaned || '未命名签名').slice(0, 40);
}

/** 校验 PNG 魔数与体积，返回纯 Base64 内容（不含 data URL 前缀） */
export function normalizePngDataUrl(input: string): string {
  const raw = typeof input === 'string' ? input.replace(/^data:image\/png;base64,/i, '') : '';
  const buf = Buffer.from(raw, 'base64');
  if (buf.length < PNG_MAGIC.length || !buf.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    throw new Error('仅支持 PNG 格式的签名或印章图片');
  }
  if (buf.length > MAX_PNG_BYTES) throw new Error('签名图片不能超过 2 MB');
  return buf.toString('base64');
}

export function listSignatures(userDataDir: string): SignatureItem[] {
  const index = readIndex(userDataDir);
  const dir = getSignaturesDir(userDataDir);
  return Object.entries(index)
    .map(([id, name]) => {
      const file = path.join(dir, `${id}.png`);
      if (!/^[a-zA-Z0-9_-]+$/.test(id) || !fs.existsSync(file)) return null;
      return { id, name, dataUrl: `data:image/png;base64,${fs.readFileSync(file).toString('base64')}` };
    })
    .filter((item): item is SignatureItem => item !== null)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

export function saveSignature(userDataDir: string, name: string, pngDataUrl: string): SignatureItem {
  const base64 = normalizePngDataUrl(pngDataUrl);
  const id = `sig-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const dir = getSignaturesDir(userDataDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.png`), Buffer.from(base64, 'base64'));
  const index = readIndex(userDataDir);
  const safeName = sanitizeName(name);
  index[id] = safeName;
  writeIndex(userDataDir, index);
  return { id, name: safeName, dataUrl: `data:image/png;base64,${base64}` };
}

export function importSignature(userDataDir: string, sourcePngPath: string, name?: string): SignatureItem {
  const buf = fs.readFileSync(sourcePngPath);
  if (buf.length < PNG_MAGIC.length || !buf.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    throw new Error('仅支持 PNG 格式的透明印章图片');
  }
  const displayName = name || path.basename(sourcePngPath, path.extname(sourcePngPath));
  return saveSignature(userDataDir, displayName, `data:image/png;base64,${buf.toString('base64')}`);
}

export function renameSignature(userDataDir: string, id: string, name: string): SignatureItem[] {
  const index = readIndex(userDataDir);
  if (Object.prototype.hasOwnProperty.call(index, id)) index[id] = sanitizeName(name);
  writeIndex(userDataDir, index);
  return listSignatures(userDataDir);
}

export function deleteSignature(userDataDir: string, id: string): SignatureItem[] {
  const index = readIndex(userDataDir);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) return listSignatures(userDataDir);
  delete index[id];
  const png = path.join(getSignaturesDir(userDataDir), `${id}.png`);
  if (fs.existsSync(png)) {
    try { fs.unlinkSync(png); } catch { /* 忽略删除失败 */ }
  }
  writeIndex(userDataDir, index);
  return listSignatures(userDataDir);
}
