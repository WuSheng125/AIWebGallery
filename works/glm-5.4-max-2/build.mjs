// 构建脚本：用 esbuild 把 src/ 打包成传统 <script> 可加载的 app.js（IIFE），
// 这样 index.html 直接双击（file://）即可运行，无需服务器。
//   node build.mjs              一次性构建
//   node build.mjs --watch      监听变化自动重建
//   node build.mjs --serve      监听 + 启动静态服务器 http://localhost:8080
import * as esbuild from 'esbuild';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const watch = process.argv.includes('--watch');
const serve = process.argv.includes('--serve');
const dev = watch || serve;

/** @type {esbuild.BuildOptions} */
const options = {
  entryPoints: [join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  outfile: join(root, 'app.js'),
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"' },
};

const t0 = performance.now();
const ctx = await esbuild.context(options);
await ctx.rebuild();
console.log(`[build] app.js 已生成 (${Math.round(performance.now() - t0)} ms)`);

if (watch) {
  await ctx.watch();
  console.log('[build] 正在监听 src/ 变化…');
} else if (!serve) {
  await ctx.dispose();   // 一次性构建：释放 esbuild 子进程，让 Node 退出
}

if (serve) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8' };
  createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/' || p === '') p = '/index.html';
      const file = normalize(join(root, p));
      if (!file.startsWith(root)) throw new Error('forbidden');
      const s = await stat(file);
      const body = await readFile(s.isDirectory() ? join(file, 'index.html') : file);
      res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  }).listen(8080, () => console.log('[serve] http://localhost:8080'));
}
