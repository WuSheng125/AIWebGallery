// 吸积盘程序化纹理：x 轴为方位角（无缝循环），y 轴为半径。
// R 通道：被方位向拉长的湍流条纹 + 同心"纹道"；G 通道：精细细节噪声。
// 着色器用开普勒较差自转对它采样（双相位流动），形成电影中那种旋转的螺旋条纹。
import * as THREE from 'three';

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (i, n) => ((i % n) + n) % n;

// u 方向周期为 nu 个格子的值噪声
function pnoise(u, v, nu, nv, seed) {
  const x = u * nu, y = v * nv;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(x - ix), fy = smooth(y - iy);
  const x0 = wrap(ix, nu), x1 = wrap(ix + 1, nu);
  const y0 = Math.min(iy, nv), y1 = Math.min(iy + 1, nv);
  const c00 = hash2(x0, y0, seed), c10 = hash2(x1, y0, seed);
  const c01 = hash2(x0, y1, seed), c11 = hash2(x1, y1, seed);
  const a = c00 + (c10 - c00) * fx, b = c01 + (c11 - c01) * fx;
  return a + (b - a) * fy;
}

function fbm(u, v, nu, nv, oct, seed) {
  let s = 0, amp = 0.5, sum = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * pnoise(u, v, nu, nv, seed + i * 37);
    sum += amp;
    nu *= 2; nv *= 2; amp *= 0.5;
  }
  return s / sum;
}

export function createDiskTexture(W = 1024, H = 512) {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      // 条纹：方位向拉长（10 格 vs 48 格），叠加多倍频形成湍流细丝
      const s = fbm(u, v, 10, 48, 5, 101);
      const g = fbm(u, v, 24, 160, 3, 707);
      // 螺旋"纹道"：随半径缠绕两圈，并被条纹噪声扰动
      const lane = 0.5 + 0.5 * Math.sin(2 * Math.PI * (v * 22 - u * 2 + (s - 0.5) * 1.6));
      let r = (0.2 + 0.8 * s) * (0.76 + 0.24 * lane) + (g - 0.5) * 0.2;
      r = Math.min(1, Math.max(0, r));
      const o = (y * W + x) * 4;
      data[o] = r * 255;
      data[o + 1] = g * 255;
      data[o + 2] = 0;
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  tex.userData.texelSize = null; // 由调用方按盘的径向范围填写
  return tex;
}
