import { copyFile, lstat, mkdir, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = await realpath(fileURLToPath(new URL('..', import.meta.url)));
const worksRoot = path.join(root, 'works');
const output = path.join(root, '_site');

// Only these browser assets enter the published site. Source servers, caches,
// dependencies, and historical development scripts stay in the original folders.
const galleryAssets = ['index.html', 'gallery.css', 'gallery.js', 'works.json', 'previews', 'assets'];
const demos = [
  { id: 'claude-fable-5.2-extra', assets: ['index.html'] },
  { id: 'claude-haiku-5.5-medium', assets: ['index.html', 'style.css', 'shaders.js', 'main.js'] },
  { id: 'claude-opus-5.5-max', assets: ['index.html', 'css', 'js'] },
  { id: 'claude-sonnet-5.5-medium', assets: ['index.html'] },
  { id: 'deepseek-v41-flash-1017-high', assets: ['index.html', 'styles.css', 'app.js'] },
  { id: 'deepseek-v41-flash-1017-max', assets: ['index.html', 'styles.css', 'js'] },
  { id: 'gemini-3.8-flash-high', assets: ['index.html'] },
  { id: 'gemini-4-argon-high', assets: ['index.html', 'styles.css', 'js', 'vendor/three.min.js'] },
  { id: 'gemini-4-carbon-high', directory: 'dist' },
  { id: 'gemini-4-hydrogen-xhigh', directory: 'dist' },
  { id: 'gemini-4-neon-high', assets: ['index.html', 'css', 'js'] },
  { id: 'glm-5.3-max', assets: ['index.html', 'css', 'js'] },
  { id: 'glm-5.4-max-1', directory: 'dist' },
  { id: 'glm-5.4-max-2', assets: ['index.html', 'style.css', 'app.js'] },
  { id: 'gpt-6-astra-ultra', assets: ['index.html', 'style.css', 'renderer.js', 'app.js'] },
  { id: 'gpt-6.1-sol-ultra', assets: [{ source: 'gargantua.html', target: 'index.html' }] },
  { id: 'gpt-6.1-terra-ultra', assets: ['index.html', 'style.css', 'blackhole.js', 'app.js'] },
  { id: 'gpt-6.2-astra-max', assets: ['index.html', 'styles.css', 'optics.js', 'renderer.js', 'app.js', 'assets'] },
  { id: 'gpt-6.2-sol-max', assets: ['index.html', 'observatory.css', 'renderer.js', 'observatory.js'] },
  { id: 'gpt-6.3-astra-ultra', assets: ['index.html'] },
  { id: 'grok-4.7-xhigh', assets: ['index.html', 'style.css', 'app.js'] },
  { id: 'hy4-high', assets: ['index.html', 'css', 'js'] },
  { id: 'hy4-preview-high', assets: ['index.html', 'css', 'js'] },
  { id: 'kimi-k3.1-pro-max', directory: 'dist' },
  { id: 'kimi-k3.1-pro-max-2', directory: 'dist' },
  { id: 'mimo-v2.6-pro-high', assets: ['index.html', 'css', 'js'] },
  { id: 'minimax-m3-max', assets: ['index.html', 'css', 'js'] },
  { id: 'minimax-m4-max', assets: ['index.html', 'styles.css', 'dist/app.js'] },
  { id: 'muse-spark-1.3-xhigh', assets: ['index.html'] },
  { id: 'qwen3.8-max-0902-high', assets: ['index.html', 'css', 'js'] },
  { id: 'qwen4-max-preview-xhigh', assets: ['index.html', 'css', 'js', 'vendor/three.min.js'] },
  { id: 'qwen4-max-xhigh', assets: ['index.html', 'css', 'js'] },
  { id: 'step-5-high', directory: 'dist' },
  { id: 'step-5-preview-high', assets: ['index.html', 'css', 'js', 'shaders'] },
];

async function required(source) {
  try {
    const info = await lstat(source);
    if (info.isSymbolicLink()) throw new Error(`不复制符号链接：${path.relative(root, source)}`);
    if (!info.isFile() && !info.isDirectory()) throw new Error(`不支持的文件类型：${path.relative(root, source)}`);
    return info;
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`缺少已保存的发布资源：${path.relative(root, source)}`);
    }
    throw error;
  }
}

async function copyAsset(source, target) {
  const info = await required(source);
  if (info.isDirectory()) {
    await mkdir(target, { recursive: true });
    for (const entry of await readdir(source)) {
      await copyAsset(path.join(source, entry), path.join(target, entry));
    }
  } else {
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
  }
}

try {
  // Detect missing entry assets before replacing the previous build.
  for (const asset of galleryAssets) await required(path.join(root, asset));
  for (const demo of demos) {
    if (demo.directory) {
      await required(path.join(worksRoot, demo.id, demo.directory, 'index.html'));
    } else {
      for (const asset of demo.assets) {
        await required(path.join(worksRoot, demo.id, typeof asset === 'string' ? asset : asset.source));
      }
    }
  }

  // The sole deletion target is the direct _site child of this resolved project.
  if (path.dirname(output) !== root || path.basename(output) !== '_site') {
    throw new Error('发布目录不在预期位置，已停止构建。');
  }
  try {
    const info = await lstat(output);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error('_site 必须是项目内的普通目录，已停止构建。');
    }
    const resolved = await realpath(output);
    if (resolved !== output) throw new Error('_site 的实际路径不符合预期，已停止构建。');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });

  for (const asset of galleryAssets) {
    await copyAsset(path.join(root, asset), path.join(output, asset));
  }
  for (const demo of demos) {
    const destination = path.join(output, 'demos', demo.id);
    if (demo.directory) {
      await copyAsset(path.join(worksRoot, demo.id, demo.directory), destination);
    } else {
      for (const asset of demo.assets) {
        const source = typeof asset === 'string' ? asset : asset.source;
        const target = typeof asset === 'string' ? asset : asset.target;
        await copyAsset(path.join(worksRoot, demo.id, source), path.join(destination, target));
      }
    }
  }
  await writeFile(path.join(output, '.nojekyll'), '', 'utf8');
  console.log(`已组装 ${demos.length} 个作品：${output}`);
  console.log('执行 npm run serve 后访问 http://127.0.0.1:4173/AIWebGallery/');
} catch (error) {
  console.error(`构建失败：${error.message}`);
  process.exitCode = 1;
}
