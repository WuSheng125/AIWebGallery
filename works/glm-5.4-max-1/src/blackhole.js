import * as THREE from 'three';
import vert from './shaders/blackhole.vert.glsl?raw';
import frag from './shaders/blackhole.frag.glsl?raw';

// Tanner Helland 黑体色度近似，返回归一化 RGB
function blackbodyRGB(kelvin) {
  const t = Math.min(40000, Math.max(1000, kelvin)) * 0.01;
  const c = (x) => Math.min(1, Math.max(0, x));
  if (t <= 66) {
    return [1, c(0.3900816 * Math.log(t) - 0.6318414), t <= 19 ? 0 : c(0.5432068 * Math.log(t - 10) - 1.19625)];
  }
  return [c(1.292936 * Math.pow(t - 60, -0.1332047)), c(1.1298909 * Math.pow(t - 60, -0.0755148)), 1];
}

// 把黑体色度烘焙成 256x1 查找纹理，着色器里用一次采样代替 pow / log
function makeBlackbodyLUT() {
  const N = 256;
  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const kelvin = 1000 + (i / (N - 1)) * 30000;
    const [r, g, b] = blackbodyRGB(kelvin);
    data[i * 4] = Math.round(r * 255);
    data[i * 4 + 1] = Math.round(g * 255);
    data[i * 4 + 2] = Math.round(b * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// 256x256 伪随机噪声纹理：重复环绕 + 双线性过滤，着色器里用它做极廉价的三维 value noise
function makeNoiseTexture() {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 256) | 0;
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// 创建一个只包含全屏面的场景，所有视觉均由片元着色器计算
export function createBlackHole(params, quality) {
  const uniforms = {
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3(0, 0, 19) },
    uCamBasis: { value: new THREE.Matrix3() },
    uTanHalfFov: { value: Math.tan((params.fov * Math.PI) / 360) },
    uPixAng: { value: 0.001 },

    uMaxSteps: { value: quality.steps },
    uBend: { value: quality.bend },
    uEscapeRadius: { value: 30 },
    uLensing: { value: params.lensing },

    uDiskInner: { value: params.diskInner },
    uDiskOuter: { value: params.diskOuter },
    uDiskThickness: { value: params.diskThickness },
    uDiskBrightness: { value: params.diskBrightness },
    uDiskTemp: { value: params.diskTemp },
    uDoppler: { value: params.doppler },
    uNoiseScale: { value: params.noiseScale },
    uDiskSpeed: { value: params.diskSpeed },

    uStarDensity: { value: params.starDensity },
    uStarBrightness: { value: params.starBrightness },
    uNebula: { value: params.nebula },
    uBlackbody: { value: makeBlackbodyLUT() },
    uNoiseTex: { value: makeNoiseTexture() },
  };

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: vert,
    fragmentShader: frag,
    depthTest: false,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;

  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // 参数名到 uniform 的一一映射
  const UNIFORM_KEYS = [
    'lensing',
    'diskInner',
    'diskOuter',
    'diskThickness',
    'diskBrightness',
    'diskTemp',
    'doppler',
    'noiseScale',
    'diskSpeed',
    'starDensity',
    'starBrightness',
    'nebula',
  ];

  function syncFrom(src) {
    for (const key of UNIFORM_KEYS) {
      uniforms['u' + key[0].toUpperCase() + key.slice(1)].value = src[key];
    }
    uniforms.uTanHalfFov.value = Math.tan((src.fov * Math.PI) / 360);
  }

  function setQuality(q) {
    uniforms.uMaxSteps.value = q.steps;
    uniforms.uBend.value = q.bend;
  }

  return { scene, camera, uniforms, material, syncFrom, setQuality };
}
