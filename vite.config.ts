import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { version } from './package.json';

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(version)
  },
  root: './src/renderer',
  base: './',
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        /** 按依赖域拆包，消除单一巨型 chunk 并提升浏览器缓存命中率 */
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react-vendor';
          if (/[\\/](markdown-it|turndown|linkify-it|mdurl|entities|uc\.micro)[\\/]/.test(id)) {
            return 'markdown-vendor';
          }
          if (/[\\/](katex|highlight\.js)[\\/]/.test(id)) return 'rich-vendor';
          if (/[\\/]pdfjs-dist[\\/]/.test(id)) return 'pdf-vendor';
        }
      }
    }
  },
  server: {
    port: 5173
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src/renderer')
    }
  }
});
