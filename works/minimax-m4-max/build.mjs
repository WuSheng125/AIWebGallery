// Bundles src/ into a single classic script (dist/app.js) so that index.html
// works both from a static server and when opened directly from disk.
//
//   node build.mjs            one-off build (minified)
//   node build.mjs --watch    rebuild on change

import { build, context } from 'esbuild';

const options = {
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  outfile: 'dist/app.js',
  minify: !process.argv.includes('--dev'),
  sourcemap: process.argv.includes('--dev') ? 'inline' : false,
  loader: { '.glsl': 'text' },
  legalComments: 'none',
  logLevel: 'info',
};

if (process.argv.includes('--watch')) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('watching src/ …');
} else {
  await build(options);
}
