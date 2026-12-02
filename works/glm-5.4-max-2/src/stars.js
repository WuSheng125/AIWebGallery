// 程序化星空：等距柱状画布（银河带 + 星星）→ GPU 转换为 sRGB 立方体贴图。
// 着色器按弯曲后的光线方向采样它，因此星光也会被引力透镜扭曲成弧。
import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashInt(x, y, z, seed) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^
          Math.imul(z | 0, 0x9e3779b1) ^ Math.imul(seed | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function vnoise(x, y, z, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const c000 = hashInt(ix, iy, iz, seed),     c100 = hashInt(ix + 1, iy, iz, seed);
  const c010 = hashInt(ix, iy + 1, iz, seed), c110 = hashInt(ix + 1, iy + 1, iz, seed);
  const c001 = hashInt(ix, iy, iz + 1, seed), c101 = hashInt(ix + 1, iy, iz + 1, seed);
  const c011 = hashInt(ix, iy + 1, iz + 1, seed), c111 = hashInt(ix + 1, iy + 1, iz + 1, seed);
  const x00 = c000 + (c100 - c000) * fx, x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx, x11 = c011 + (c111 - c011) * fx;
  const y0 = x00 + (x10 - x00) * fy, y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

function fbm(x, y, z, oct, seed) {
  let a = 0, amp = 0.5, sum = 0;
  for (let i = 0; i < oct; i++) {
    a += amp * vnoise(x, y, z, seed + i * 101);
    sum += amp;
    x *= 2.03; y *= 2.03; z *= 2.03;
    amp *= 0.5;
  }
  return a / sum;
}

// 与着色器中相同的黑体近似（归一化到最大通道为 1）
export function blackbodyRGB(t) {
  const k = Math.pow(t, -1.5);
  const r = 56100000 * k + 148;
  const g = t > 6500 ? 35200000 * k + 184 : 100.04 * Math.log(t) - 623.6;
  const b = 194.18 * Math.log(t) - 1448.6;
  const c = [r, g, b].map((v) => Math.min(1, Math.max(0, v / 255)));
  return t < 1000 ? c.map((v) => v * t / 1000) : c;
}

function srgb(v) {
  v = Math.min(1, Math.max(0, v));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * 生成星空立方体贴图。
 * @param {THREE.WebGLRenderer} renderer
 */
export function createStarCube(renderer, { cubeSize = 2048, eqW = 4096, eqH = 2048, seed = 7 } = {}) {
  const rng = mulberry32(seed);

  // 银河带：低分辨率逐像素生成，再放大（低频内容，放大无损观感）
  const bw = 1024, bh = 512;
  const bc = document.createElement('canvas');
  bc.width = bw; bc.height = bh;
  const bctx = bc.getContext('2d');
  const img = bctx.createImageData(bw, bh);
  const nl = Math.hypot(0.42, 0.72, 0.55);
  const n = [0.42 / nl, 0.72 / nl, 0.55 / nl];
  for (let y = 0; y < bh; y++) {
    const lat = (0.5 - y / bh) * Math.PI;
    const cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < bw; x++) {
      const lon = (x / bw - 0.5) * 2 * Math.PI;
      const dx = cl * Math.cos(lon), dy = sl, dz = cl * Math.sin(lon);
      const b = dx * n[0] + dy * n[1] + dz * n[2];
      const band = Math.exp(-(b * b) / (2 * 0.085 * 0.085));
      const cloud = fbm(dx * 3.5, dy * 3.5, dz * 3.5, 4, 11);
      const dust = fbm(dx * 7 + 3, dy * 7, dz * 7, 3, 23);
      let I = band * (0.12 + 0.88 * Math.pow(cloud, 1.7)) * 0.16;
      I *= 1 - 0.85 * smoothstep(0.5, 0.68, dust) * band;    // 尘埃带
      const warm = fbm(dx * 2 + 9, dy * 2, dz * 2, 2, 31);
      const o = (y * bw + x) * 4;
      img.data[o]     = srgb(I * (0.80 + 0.25 * warm)) * 255;
      img.data[o + 1] = srgb(I * (0.80 + 0.10 * warm)) * 255;
      img.data[o + 2] = srgb(I * (0.90 + 0.10 * (1 - warm))) * 255;
      img.data[o + 3] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);

  // 主画布
  const cv = document.createElement('canvas');
  cv.width = eqW; cv.height = eqH;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, eqW, eqH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bc, 0, 0, eqW, eqH);

  // 星星
  const N = 14000;
  const temps = [[0.14, 14000], [0.46, 9000], [0.76, 6500], [0.93, 4500], [1.01, 3000]];
  for (let i = 0; i < N; i++) {
    const z = rng() * 2 - 1, a = rng() * Math.PI * 2, r = Math.sqrt(Math.max(0, 1 - z * z));
    let dx = r * Math.cos(a), dy = z, dz = r * Math.sin(a);
    if (rng() < 0.45) {
      // 向银河面集中
      const g = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
      const f = Math.min(1, Math.abs(g) * 0.22 + 0.03);
      const b = dx * n[0] + dy * n[1] + dz * n[2];
      dx -= n[0] * b * (1 - f); dy -= n[1] * b * (1 - f); dz -= n[2] * b * (1 - f);
      const L = Math.hypot(dx, dy, dz); dx /= L; dy /= L; dz /= L;
    }
    const lat = Math.asin(Math.max(-1, Math.min(1, dy)));
    const lon = Math.atan2(dz, dx);
    const px = (lon / (2 * Math.PI) + 0.5) * eqW;
    const py = (0.5 - lat / Math.PI) * eqH;
    const m = Math.pow(rng(), 3.2);
    const tr = rng();
    const T = temps.find((t) => tr < t[0])[1];
    const col = blackbodyRGB(T).map(srgb);
    const size = 0.45 + 2.2 * m;
    const alpha = 0.35 + 0.65 * m;
    const sx = size / Math.max(0.12, Math.cos(lat));     // 极点附近经度方向拉伸补偿
    if (m > 0.8) drawStar(ctx, px, py, sx * 4.5, size * 4.5, col, 0.06 + 0.05 * m);
    drawStar(ctx, px, py, sx, size, col, alpha);
  }

  const eq = new THREE.CanvasTexture(cv);
  eq.colorSpace = THREE.SRGBColorSpace;
  eq.mapping = THREE.EquirectangularReflectionMapping;
  eq.generateMipmaps = true;
  eq.minFilter = THREE.LinearMipmapLinearFilter;
  eq.magFilter = THREE.LinearFilter;

  const cubeRT = new THREE.WebGLCubeRenderTarget(cubeSize);
  cubeRT.fromEquirectangularTexture(renderer, eq);
  eq.dispose();
  return cubeRT.texture;
}

function drawStar(ctx, x, y, rx, ry, col, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx / ry, 1);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ry);
  const c = (a) => `rgba(${col[0] * 255 | 0},${col[1] * 255 | 0},${col[2] * 255 | 0},${a})`;
  g.addColorStop(0, c(alpha));
  g.addColorStop(0.35, c(alpha * 0.55));
  g.addColorStop(1, c(0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, ry, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
