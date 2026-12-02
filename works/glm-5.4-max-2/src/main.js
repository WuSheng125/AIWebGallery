import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { blackHoleVert, blackHoleFrag } from './shaders.js';
import { createStarCube } from './stars.js';
import { createDiskTexture } from './diskTexture.js';
import { createUI, defaultState, PARAMS, PRESETS } from './ui.js';

const DEFAULT_VIEW = { dist: 24, polar: 85 };      // polar：自 +y 轴起算的极角（度），85° ≈ 几乎侧视、略高于盘面
const MAX_PIXELS = 2.2e6;                          // 画质 1.0 对应的像素上限（≈1080p），避免 4K 屏过载
const DISK_TEX_H = 512;

const QUALITY = {
  low:    { scale: 0.5,  steps: 160, stepScale: 1.0,  samples: 1 },
  medium: { scale: 0.75, steps: 224, stepScale: 0.8,  samples: 1 },
  high:   { scale: 1.0,  steps: 320, stepScale: 0.6,  samples: 1 },
  ultra:  { scale: 1.0,  steps: 448, stepScale: 0.45, samples: 2 },
};

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

function showError(msg) {
  const e = document.getElementById('error');
  e.hidden = false;
  e.textContent = msg;
  document.getElementById('loading').classList.add('hidden');
}

async function main() {
  const canvas = document.getElementById('view');
  const loading = document.getElementById('loading');
  const loadingText = loading.querySelector('p');
  const hud = document.getElementById('hud');
  const panel = document.getElementById('panel');

  const url = new URLSearchParams(location.search);
  const state = defaultState();

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  } catch (err) {
    showError('无法创建 WebGL 上下文：' + err.message);
    return;
  }
  if (!renderer.capabilities.isWebGL2) {
    showError('当前浏览器不支持 WebGL2，请使用最新版 Chrome / Edge / Firefox。');
    return;
  }

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = true;

  // ---------- 着色器与 uniform ----------
  const uniforms = {
    uCamPos: { value: new THREE.Vector3() },
    uCamRight: { value: new THREE.Vector3() },
    uCamUp: { value: new THREE.Vector3() },
    uCamFwd: { value: new THREE.Vector3() },
    uTanHalfFov: { value: Math.tan((60 * Math.PI) / 360) },
    uAspect: { value: 1 },
    uPixelSize: { value: new THREE.Vector2(1 / 1000, 1 / 1000) },
    uTime: { value: 0 },
    uRs: { value: state.rs },
    uInner: { value: state.inner },
    uOuter: { value: state.outer },
    uTemp: { value: state.temp },
    uBrightness: { value: state.brightness },
    uOpacity: { value: state.opacity },
    uDoppler: { value: state.doppler },
    uSpinSpeed: { value: state.spin },
    uStarBrightness: { value: state.stars },
    uMaxSteps: { value: 224 },
    uStepScale: { value: 0.8 },
    uSamples: { value: 1 },
    uEscape: { value: 40 },
    uTexel: { value: (state.outer - state.inner) / DISK_TEX_H },
    uStars: { value: null },
    uDiskTex: { value: null },
  };

  // 注意：ShaderMaterial 在 WebGL2 下始终以 GLSL ES 3.0 编译（#version 300 es），
  // 因此可直接使用 textureLod；不要设置 glslVersion=GLSL3，否则 three 不再定义 gl_FragColor。
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: blackHoleVert,
    fragmentShader: blackHoleFrag,
    depthTest: false,
    depthWrite: false,
  });

  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // ---------- 纹理生成（同步、耗时约 1~2 秒） ----------
  loadingText.textContent = '正在生成吸积盘纹理…';
  await nextFrame();
  const diskTex = createDiskTexture(1024, DISK_TEX_H);
  diskTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  uniforms.uDiskTex.value = diskTex;

  loadingText.textContent = '正在生成星空立方体贴图…';
  await nextFrame();
  uniforms.uStars.value = createStarCube(renderer, { cubeSize: 2048, eqW: 4096, eqH: 2048 });

  // ---------- 后期：泛光 + ACES 色调映射 ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, orthoCam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1024, 1024), state.bloom, 0.35, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  renderer.toneMappingExposure = state.exposure;

  // ---------- 相机控制 ----------
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);   // 仅作为 OrbitControls 的载体；投影由着色器负责
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 3;
  controls.maxDistance = 60;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.9;
  controls.autoRotateSpeed = state.rotateSpeed;
  controls.minPolarAngle = 0.02;
  controls.maxPolarAngle = Math.PI - 0.02;

  function setView({ dist, polar }) {
    const th = (polar * Math.PI) / 180;
    const cur = camera.position;
    const az = cur.lengthSq() > 1e-6 ? Math.atan2(cur.z, cur.x) : 0;
    camera.position.set(dist * Math.sin(th) * Math.cos(az), dist * Math.cos(th), dist * Math.sin(th) * Math.sin(az));
    controls.update();
  }
  setView(DEFAULT_VIEW);
  canvas.addEventListener('dblclick', () => setView(DEFAULT_VIEW));

  // ---------- 画质 / 自适应分辨率 ----------
  const quality = { mode: 'auto', scale: 0.7, steps: 224, stepScale: 0.8, samples: 1, baseW: 2, baseH: 2, ema: 16 };
  let renderW = 2, renderH = 2, warmup = 60;

  function computeBase() {
    const W = canvas.width, H = canvas.height;
    const s = Math.min(1, Math.sqrt(MAX_PIXELS / (W * H)));
    quality.baseW = Math.max(2, Math.round(W * s));
    quality.baseH = Math.max(2, Math.round(H * s));
  }
  function applySize() {
    renderW = Math.max(2, Math.round(quality.baseW * quality.scale));
    renderH = Math.max(2, Math.round(quality.baseH * quality.scale));
    composer.setPixelRatio(1);
    composer.setSize(renderW, renderH);
    uniforms.uPixelSize.value.set(2 / renderW, 2 / renderH);
    uniforms.uAspect.value = canvas.width / canvas.height;
    uniforms.uMaxSteps.value = quality.steps;
    uniforms.uStepScale.value = quality.stepScale;
    uniforms.uSamples.value = quality.samples;
  }
  function setQuality(mode) {
    quality.mode = mode;
    if (mode === 'auto') {
      quality.steps = 224; quality.stepScale = 0.8; quality.samples = 1;
    } else {
      Object.assign(quality, QUALITY[mode]);
    }
    applySize();
  }
  function adapt(dtMs) {
    if (quality.mode !== 'auto') return;
    if (warmup > 0) { warmup--; return; }
    quality.ema = quality.ema * 0.92 + Math.min(dtMs, 100) * 0.08;
    if (++adapt.n % 30 !== 0) return;
    const t = quality.ema;
    if (t > 20 && quality.scale > 0.35) {
      quality.scale = Math.max(0.35, quality.scale * 0.88);
      applySize();
    } else if (t < 12 && quality.scale < 1) {
      quality.scale = Math.min(1, quality.scale * 1.08);
      applySize();
    } else if (quality.scale <= 0.36 && t > 24 && quality.steps > 160) {
      quality.steps = 160; quality.stepScale = 1.0; applySize();
    } else if (quality.scale >= 0.99 && t < 9 && quality.steps < 320) {
      quality.steps = 320; quality.stepScale = 0.6; applySize();
    }
  }
  adapt.n = 0;

  function onResize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    computeBase();
    applySize();
  }
  window.addEventListener('resize', onResize);
  onResize();

  // ---------- UI ----------
  function applyParam(key, value) {
    switch (key) {
      case '__preset': applyPreset(value); return;
      case '__resetView': setView(DEFAULT_VIEW); return;
      case 'rs': uniforms.uRs.value = value; break;
      case 'inner': uniforms.uInner.value = value; break;
      case 'outer': uniforms.uOuter.value = value; break;
      case 'temp': uniforms.uTemp.value = value; break;
      case 'brightness': uniforms.uBrightness.value = value; break;
      case 'opacity': uniforms.uOpacity.value = value; break;
      case 'doppler': uniforms.uDoppler.value = value; break;
      case 'spin': uniforms.uSpinSpeed.value = value; break;
      case 'stars': uniforms.uStarBrightness.value = value; break;
      case 'fov': uniforms.uTanHalfFov.value = Math.tan((value * Math.PI) / 360); break;
      case 'bloom': bloom.strength = value; break;
      case 'exposure': renderer.toneMappingExposure = value; break;
      case 'quality': setQuality(value); break;
      case 'showStats': hud.classList.toggle('hidden', !value); break;
      case 'autoRotate': controls.autoRotate = !!value; break;
      case 'rotateSpeed': controls.autoRotateSpeed = value; break;
    }
    if (key === 'inner' || key === 'outer') uniforms.uTexel.value = (state.outer - state.inner) / DISK_TEX_H;
  }
  function applyPreset(key) {
    const p = PRESETS.find((x) => x.key === key);
    if (!p) return;
    for (const [k, v] of Object.entries(p.values)) {
      state[k] = v;
      ui.sync(k, v);
      applyParam(k, v);
    }
    if (p.camera) setView(p.camera);
    panel.querySelectorAll('.chip[data-preset]').forEach((b) => b.classList.toggle('active', b.dataset.preset === key));
  }

  const ui = createUI(panel, state, (key, value) => applyParam(key, value));
  hud.classList.toggle('hidden', !state.showStats);
  panel.querySelector('.icon-btn').addEventListener('click', () => document.body.classList.add('panel-hidden'));

  // 重新展开面板的浮动按钮
  const openBtn = document.createElement('button');
  openBtn.className = 'open-btn';
  openBtn.textContent = '‹ 参数';
  openBtn.addEventListener('click', () => document.body.classList.remove('panel-hidden'));
  document.body.appendChild(openBtn);

  // 键盘快捷键：H 面板 · R 复位视角 · 空格 暂停/继续环绕
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('panel-hidden');
    else if (e.key === 'r' || e.key === 'R') setView(DEFAULT_VIEW);
    else if (e.key === ' ') { e.preventDefault(); const v = !state.autoRotate; state.autoRotate = v; ui.sync('autoRotate', v); applyParam('autoRotate', v); }
  });

  // URL 参数覆盖（便于分享特定效果 / 测试）：?doppler=1&quality=low
  for (const p of PARAMS) {
    if (!url.has(p.key)) continue;
    const raw = url.get(p.key);
    const v = p.type === 'toggle' ? raw === '1' || raw === 'true' : p.type === 'select' ? raw : +raw;
    if (p.type !== 'toggle' && p.type !== 'select' && Number.isNaN(v)) continue;
    state[p.key] = v;
    ui.sync(p.key, v);
    applyParam(p.key, v);
  }

  // ---------- 渲染循环 ----------
  const UP = new THREE.Vector3(0, 1, 0);
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), upv = new THREE.Vector3();
  let last = performance.now(), time = 0, fpsAcc = 0, fpsFrames = 0, frames = 0;
  const statsEl = document.createElement('div');
  statsEl.className = 'stats';
  hud.appendChild(statsEl);

  function qualityText() {
    return quality.mode === 'auto' ? `自动 ${Math.round(quality.scale * 100)}%` : ({ low: '低', medium: '中', high: '高', ultra: '超高' })[quality.mode];
  }

  let rafId = 0;
  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    time += dt;
    frames++;

    controls.autoRotate = !!state.autoRotate;
    controls.update();
    camera.updateMatrixWorld();
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    right.crossVectors(fwd, UP).normalize();
    upv.crossVectors(right, fwd);
    uniforms.uCamPos.value.copy(camera.position);
    uniforms.uCamFwd.value.copy(fwd);
    uniforms.uCamRight.value.copy(right);
    uniforms.uCamUp.value.copy(upv);
    uniforms.uEscape.value = Math.max(30, camera.position.length()) * 1.2;
    uniforms.uTime.value = time;

    composer.render();
    adapt(dt * 1000);

    fpsAcc += dt; fpsFrames++;
    if (fpsAcc >= 0.5) {
      statsEl.textContent = `${(fpsFrames / fpsAcc).toFixed(0)} FPS  ·  ${renderW}×${renderH}  ·  画质 ${qualityText()}`;
      fpsAcc = 0; fpsFrames = 0;
    }
  }

  // 调试 / 自动化钩子
  window.__bh = {
    state, uniforms, renderer, quality, controls, camera,
    get frames() { return frames; },
    set(k, v) { state[k] = v; ui.sync(k, v); applyParam(k, v); },
    view(v) { setView(v); },
    renderOnce() { composer.render(); },
    stop() { cancelAnimationFrame(rafId); rafId = 0; },
    start() { if (!rafId) { last = performance.now(); rafId = requestAnimationFrame(frame); } },
  };

  loading.classList.add('hidden');
  window.__bh.ready = true;
  requestAnimationFrame(frame);
}

requestAnimationFrame(() => setTimeout(() => {
  main().catch((err) => { console.error(err); showError('初始化失败：' + (err && err.message || err)); });
}, 20));
