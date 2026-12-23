import { useEffect, useState } from 'react';
import { RELEASES_LATEST_API } from '../config/site';

export interface ReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
  platform: 'macos' | 'windows' | 'linux' | 'other';
}

export interface ReleaseInfo {
  tagName: string;
  publishedAt: string | null;
  notes: string;
  htmlUrl: string;
  assets: ReleaseAsset[];
}

export type ReleaseState =
  | { status: 'loading'; data: null }
  | { status: 'ready'; data: ReleaseInfo }
  | { status: 'fallback'; data: null };

const CACHE_KEY = 'fcd-latest-release';
const CACHE_TTL = 10 * 60 * 1000; // 10 分钟

interface CacheEntry {
  timestamp: number;
  data: ReleaseInfo;
}

function classifyAsset(name: string): ReleaseAsset['platform'] {
  const lower = name.toLowerCase();
  if (/\.(dmg|pkg)$/.test(lower) || /macos|mac-|darwin|arm64|universal/.test(lower)) {
    return 'macos';
  }
  if (/\.(exe|msi)$/.test(lower) || /win32|win64|windows|nsis/.test(lower)) {
    return 'windows';
  }
  if (/\.(appimage|deb|rpm|snap)$/.test(lower) || /linux/.test(lower)) {
    return 'linux';
  }
  return 'other';
}

function parseResponse(json: unknown): ReleaseInfo | null {
  if (!json || typeof json !== 'object') return null;
  const raw = json as Record<string, unknown>;
  const tagName = typeof raw.tag_name === 'string' ? raw.tag_name : '';
  if (!tagName) return null;

  const assets: ReleaseAsset[] = Array.isArray(raw.assets)
    ? (raw.assets as Record<string, unknown>[])
        .filter((a) => typeof a.browser_download_url === 'string' && typeof a.name === 'string')
        .map((a) => ({
          name: String(a.name),
          downloadUrl: String(a.browser_download_url),
          size: typeof a.size === 'number' ? a.size : 0,
          platform: classifyAsset(String(a.name)),
        }))
    : [];

  return {
    tagName,
    publishedAt: typeof raw.published_at === 'string' ? raw.published_at : null,
    notes: typeof raw.body === 'string' ? raw.body.slice(0, 600) : '',
    htmlUrl: typeof raw.html_url === 'string' ? raw.html_url : '',
    assets,
  };
}

function readCache(): ReleaseInfo | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry;
    if (Date.now() - entry.timestamp > CACHE_TTL) return null;
    return parseResponse(entry.data) ?? null;
  } catch {
    return null;
  }
}

function writeCache(data: ReleaseInfo): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ timestamp: Date.now(), data }));
  } catch {
    // 隐私模式或存储不可用时静默忽略
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** i;
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function useLatestRelease(): ReleaseState {
  const [state, setState] = useState<ReleaseState>(() => {
    const cached = readCache();
    return cached ? { status: 'ready', data: cached } : { status: 'loading', data: null };
  });

  useEffect(() => {
    if (state.status === 'ready') return;

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);

    fetch(RELEASES_LATEST_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error(`GitHub API ${res.status}`);
        return res.json();
      })
      .then((json) => {
        const data = parseResponse(json);
        if (!data) throw new Error('Invalid release payload');
        writeCache(data);
        setState({ status: 'ready', data });
      })
      .catch(() => {
        setState({ status: 'fallback', data: null });
      })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
    // 仅在挂载时拉取一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return state;
}
