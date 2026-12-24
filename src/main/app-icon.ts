import { app, nativeImage } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

/** 优先使用打包后的应用图标，缺失时回退内联 16x16 PNG，保证托盘与窗口图标始终可见 */
export function resolveAppIcon(): Electron.NativeImage {
  const candidates = [
    path.join(__dirname, '../renderer/icon.png'),
    path.join(__dirname, '../../build/icon.png'),
    app.isPackaged ? path.join(path.dirname(app.getPath('exe')), 'icon.png') : ''
  ];
  for (const iconPath of candidates) {
    if (!iconPath) continue;
    try {
      if (fs.existsSync(iconPath)) {
        const img = nativeImage.createFromPath(iconPath);
        if (!img.isEmpty()) return img;
      }
    } catch { /* 忽略单个候选图标读取失败 */ }
  }
  return nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAK0lEQVR42mNk+M9QzwAEjDAGRhgHIzAORmAYjMA4GIFhMALLwCoMBgB09Q0Bq1fK7wAAAABJRU5ErkJggg=='
  );
}
