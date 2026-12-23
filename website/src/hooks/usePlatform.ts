import { useEffect, useState } from 'react';
import type { Platform } from '../config/site';

export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'unknown';

  const uaData = (navigator as Navigator & {
    userAgentData?: { platform?: string };
  }).userAgentData;
  const hint = uaData?.platform?.toLowerCase() ?? '';
  const ua = navigator.userAgent.toLowerCase();

  if (/mac|iphone|ipad|ipod/.test(hint) || /mac os x|macintosh/.test(ua)) return 'macos';
  if (/win/.test(hint) || /windows/.test(ua)) return 'windows';
  if (/linux|x11|chromium os|cros/.test(hint) || /linux|x11/.test(ua)) return 'linux';
  return 'unknown';
}

export function usePlatform(): Platform {
  const [platform, setPlatform] = useState<Platform>('unknown');

  useEffect(() => {
    setPlatform(detectPlatform());
  }, []);

  return platform;
}
