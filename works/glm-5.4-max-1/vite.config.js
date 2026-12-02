import { defineConfig } from 'vite';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * 构建后把 JS / CSS 内联进 index.html，生成可直接双击（file://）打开的单文件版本。
 * 输出格式为 iife，内联后不依赖任何外部文件。
 */
function singleFilePlugin() {
  return {
    name: 'gargantua:single-file',
    apply: 'build',
    enforce: 'post',
    closeBundle() {
      const dist = resolve(root, 'dist');
      const htmlPath = resolve(dist, 'index.html');
      let html = readFileSync(htmlPath, 'utf8');

      html = html.replace(
        /<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,
        (_m, href) => {
          const css = readFileSync(resolve(dist, href.replace(/^\.\//, '')), 'utf8');
          return `<style>${css}</style>`;
        },
      );

      // 输出为 iife（无 import/export），内联成 <script type="module">：
      // 内联模块脚本会延迟到 DOM 解析完成后执行，且不发起任何网络请求，因此 file:// 双击可直接打开
      html = html.replace(/<script[^>]*src="([^"]+)"[^>]*><\/script>/g, (_m, href) => {
        const js = readFileSync(resolve(dist, href.replace(/^\.\//, '')), 'utf8');
        return `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>`;
      });

      writeFileSync(htmlPath, html);

      // 所有 JS / CSS 均已内联，清理独立资源目录，dist 下只留一个 index.html
      rmSync(resolve(dist, 'assets'), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: {
    target: 'es2020',
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        format: 'iife',
      },
    },
  },
  plugins: [singleFilePlugin()],
});
