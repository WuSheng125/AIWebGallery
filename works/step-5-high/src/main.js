import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { blackHoleFragmentShader } from './shaders/blackHole.js';
import fullscreenVertexShader from './shaders/fullscreen.vert.js';

const canvas = document.querySelector('#universe');
const loadingScreen = document.querySelector('#loadingScreen');
const fpsLabel = document.querySelector('#fpsLabel');
const qualityBadge = document.querySelector('#qualityBadge');
const toastElement = document.querySelector('#toast');

const defaults = {
  mass: 1,
  spin: 0.6,
  lensing: 1,
  temperature: 6500,
  brightness: 1.15,
  thickness: 0.1,
  speed: 1,
  inclination: 12,
  exposure: 1.05,
  bloom: 0.72,
  starfield: true,
  autoOrbit: false,
};

const state = { ...defaults };
const cameraState = {
  yaw: 0.38,
  pitch: THREE.MathUtils.degToRad(state.inclination),
  distance: 18.2,
  targetYaw: 0.38,
  targetPitch: THREE.MathUtils.degToRad(state.inclination),
  targetDistance: 18.2,
};

let renderer;
let composer;
let bloomPass;
let material;
let scene;
let camera;
let toastTimer;
let renderScale = 1;
let basePixelRatio = 1;
let frameCounter = 0;
let fpsWindowStart = performance.now();
let lastFrameTime = performance.now();
let elapsed = 0;
let firstFrame = true;
let isDragging = false;
let pointerId = null;
let lastPointer = { x: 0, y: 0 };
let pointerTravel = 0;

const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;

function showToast(message) {
  toastElement.textContent = message;
  toastElement.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastElement.classList.remove('show'), 2200);
}

function formatNumber(id, value) {
  const output = document.querySelector(`#${id}Output`);
  const unit = output?.querySelector('em');
  let formatted;
  switch (id) {
    case 'mass': formatted = `${value.toFixed(2)} `; break;
    case 'spin': formatted = `${value.toFixed(2)} `; break;
    case 'lensing': formatted = `${value.toFixed(2)} `; break;
    case 'temperature': formatted = `${Math.round(value).toLocaleString('en-US')} `; break;
    case 'brightness': formatted = `${value.toFixed(2)} `; break;
    case 'thickness': formatted = `${value.toFixed(3).replace(/0$/, '')} `; break;
    case 'speed': formatted = `${value.toFixed(2)} `; break;
    case 'inclination': formatted = `${Math.round(value)} `; break;
    case 'exposure': formatted = `${value.toFixed(2)} `; break;
    case 'bloom': formatted = value.toFixed(2); break;
    default: formatted = String(value);
  }
  if (unit) output.firstChild.nodeValue = formatted;
  else output.textContent = formatted;
}

function updateRangeFill(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = Number(input.value);
  input.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`);
}

function syncUI() {
  for (const key of Object.keys(defaults)) {
    if (key === 'starfield' || key === 'autoOrbit') continue;
    const input = document.querySelector(`#${key}`);
    if (!input) continue;
    input.value = state[key];
    updateRangeFill(input);
    formatNumber(key, state[key]);
  }

  const starButton = document.querySelector('#starfieldToggle');
  starButton.classList.toggle('on', state.starfield);
  starButton.setAttribute('aria-checked', String(state.starfield));

  const orbitButton = document.querySelector('#autoOrbit');
  orbitButton.classList.toggle('on', state.autoOrbit);
  orbitButton.setAttribute('aria-checked', String(state.autoOrbit));

  document.querySelector('#iscoValue').innerHTML = `${THREE.MathUtils.lerp(3.05, 2.18, state.spin).toFixed(2)} <small>Rs</small>`;

  if (material) {
    material.uniforms.uMass.value = state.mass;
    material.uniforms.uSpin.value = state.spin;
    material.uniforms.uLensing.value = state.lensing;
    material.uniforms.uTemperature.value = state.temperature;
    material.uniforms.uBrightness.value = state.brightness;
    material.uniforms.uThickness.value = state.thickness;
    material.uniforms.uSpeed.value = state.speed;
    material.uniforms.uStarfield.value = state.starfield ? 1 : 0;
  }
  if (renderer) renderer.toneMappingExposure = state.exposure;
  if (bloomPass) bloomPass.strength = state.bloom;
}

function clearPresetSelection() {
  document.querySelectorAll('.preset').forEach((button) => button.classList.remove('active'));
}

function bindControls() {
  const rangeKeys = ['mass', 'spin', 'lensing', 'temperature', 'brightness', 'thickness', 'speed', 'inclination', 'exposure', 'bloom'];
  rangeKeys.forEach((key) => {
    const input = document.querySelector(`#${key}`);
    input.addEventListener('input', () => {
      state[key] = Number(input.value);
      if (key === 'inclination') {
        cameraState.targetPitch = THREE.MathUtils.degToRad(state.inclination);
      }
      updateRangeFill(input);
      formatNumber(key, state[key]);
      clearPresetSelection();
      syncUI();
    });
  });

  document.querySelector('#starfieldToggle').addEventListener('click', (event) => {
    state.starfield = !state.starfield;
    syncUI();
    showToast(state.starfield ? '星空背景已开启' : '星空背景已关闭');
  });

  document.querySelector('#autoOrbit').addEventListener('click', () => {
    state.autoOrbit = !state.autoOrbit;
    syncUI();
    showToast(state.autoOrbit ? '自动环绕已开启' : '自动环绕已暂停');
  });

  document.querySelector('#resetBtn').addEventListener('click', () => {
    Object.assign(state, defaults);
    Object.assign(cameraState, {
      targetYaw: 0.38,
      targetPitch: THREE.MathUtils.degToRad(defaults.inclination),
      targetDistance: 18.2,
    });
    document.querySelectorAll('.preset').forEach((button) => button.classList.toggle('active', button.dataset.preset === 'cinematic'));
    syncUI();
    showToast('已恢复电影原貌参数');
  });

  const presets = {
    cinematic: { ...defaults },
    inferno: { ...defaults, temperature: 10800, brightness: 1.62, thickness: 0.075, spin: 0.84, lensing: 1.16, exposure: 0.94, bloom: 0.96, inclination: 10 },
    azure: { ...defaults, temperature: 12800, brightness: 1.08, thickness: 0.13, spin: 0.34, lensing: 1.08, exposure: 1.14, bloom: 0.66, inclination: 19 },
    eclipse: { ...defaults, temperature: 4200, brightness: 0.76, thickness: 0.035, spin: 0.16, lensing: 0.92, exposure: 1.28, bloom: 0.42, inclination: 3 },
  };

  document.querySelectorAll('.preset').forEach((button) => {
    button.addEventListener('click', () => {
      const preset = presets[button.dataset.preset];
      Object.assign(state, preset);
      cameraState.targetPitch = THREE.MathUtils.degToRad(preset.inclination);
      document.querySelectorAll('.preset').forEach((item) => item.classList.toggle('active', item === button));
      syncUI();
      showToast(`已载入「${button.querySelector('span').textContent}」预设`);
    });
  });
}

function bindCameraControls() {
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    isDragging = true;
    pointerId = event.pointerId;
    lastPointer = { x: event.clientX, y: event.clientY };
    pointerTravel = 0;
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('dragging');
    document.querySelector('#viewHint').classList.add('hidden');
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!isDragging || event.pointerId !== pointerId) return;
    const dx = event.clientX - lastPointer.x;
    const dy = event.clientY - lastPointer.y;
    pointerTravel += Math.abs(dx) + Math.abs(dy);
    cameraState.targetYaw -= dx * 0.0052;
    cameraState.targetPitch = clamp(cameraState.targetPitch + dy * 0.0042, THREE.MathUtils.degToRad(2), THREE.MathUtils.degToRad(84));
    state.inclination = THREE.MathUtils.radToDeg(cameraState.targetPitch);
    const inclinationInput = document.querySelector('#inclination');
    inclinationInput.value = state.inclination;
    updateRangeFill(inclinationInput);
    formatNumber('inclination', state.inclination);
    clearPresetSelection();
    lastPointer = { x: event.clientX, y: event.clientY };
  });

  const endDrag = (event) => {
    if (!isDragging || (event.pointerId !== undefined && event.pointerId !== pointerId)) return;
    isDragging = false;
    canvas.classList.remove('dragging');
    if (pointerId !== null && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    pointerId = null;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    cameraState.targetDistance = clamp(cameraState.targetDistance + event.deltaY * 0.012, 11.8, 31);
    document.querySelector('#viewHint').classList.add('hidden');
  }, { passive: false });

  canvas.addEventListener('dblclick', () => {
    cameraState.targetYaw = 0.38;
    cameraState.targetPitch = THREE.MathUtils.degToRad(state.inclination);
    cameraState.targetDistance = 18.2;
    showToast('视角已归位');
  });
}

function bindTopActions() {
  document.querySelector('#captureBtn').addEventListener('click', () => {
    if (!composer) return;
    composer.render();
    canvas.toBlob((blob) => {
      if (!blob) {
        showToast('画面保存失败，请重试');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const date = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      link.href = url;
      link.download = `gargantua-${date}.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('当前观测画面已保存');
    }, 'image/png');
  });

  document.querySelector('#fullscreenBtn').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      showToast('当前浏览器不支持全屏模式');
    }
  });

  const panel = document.querySelector('#controlPanel');
  const toggle = document.querySelector('#panelToggle');
  toggle.addEventListener('click', () => {
    const closed = panel.classList.toggle('closed');
    toggle.setAttribute('aria-expanded', String(!closed));
  });

  if (window.matchMedia('(max-width: 900px)').matches) {
    panel.classList.add('closed');
    toggle.setAttribute('aria-expanded', 'false');
  }
}

function setupRenderer() {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.setClearColor(0x000000, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = state.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();
  camera = new THREE.Camera();

  const uniforms = {
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uCameraPos: { value: new THREE.Vector3() },
    uFov: { value: 43 },
    uCenterOffset: { value: 0.13 },
    uMass: { value: state.mass },
    uSpin: { value: state.spin },
    uLensing: { value: state.lensing },
    uTemperature: { value: state.temperature },
    uBrightness: { value: state.brightness },
    uThickness: { value: state.thickness },
    uSpeed: { value: state.speed },
    uStarfield: { value: 1 },
  };

  material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: fullscreenVertexShader,
    fragmentShader: blackHoleFragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), state.bloom, 0.72, 0.74);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  basePixelRatio = Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.15 : 1.35);
  resize();
}

function resize() {
  if (!renderer || !composer || !material) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const pixelRatio = Math.max(0.55, basePixelRatio * renderScale);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  material.uniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio);
  material.uniforms.uCenterOffset.value = width > 900 ? 0.13 : 0.0;
}

function updateCamera(delta) {
  if (state.autoOrbit && !isDragging) cameraState.targetYaw += delta * 0.075;
  cameraState.yaw = damp(cameraState.yaw, cameraState.targetYaw, 8, delta);
  cameraState.pitch = damp(cameraState.pitch, cameraState.targetPitch, 8, delta);
  cameraState.distance = damp(cameraState.distance, cameraState.targetDistance, 7, delta);

  const horizontal = Math.cos(cameraState.pitch) * cameraState.distance;
  material.uniforms.uCameraPos.value.set(
    Math.sin(cameraState.yaw) * horizontal,
    Math.sin(cameraState.pitch) * cameraState.distance,
    Math.cos(cameraState.yaw) * horizontal,
  );
}

function updatePerformance(now) {
  frameCounter++;
  if (now - fpsWindowStart < 700) return;
  const fps = Math.round((frameCounter * 1000) / (now - fpsWindowStart));
  fpsLabel.textContent = `${fps} FPS`;
  frameCounter = 0;
  fpsWindowStart = now;

  if (elapsed < 3 || document.hidden) return;
  let nextScale = renderScale;
  if (fps < 38) nextScale = Math.max(0.58, renderScale - 0.08);
  else if (fps > 57) nextScale = Math.min(1, renderScale + 0.035);
  if (Math.abs(nextScale - renderScale) > 0.01) {
    renderScale = nextScale;
    qualityBadge.textContent = `AUTO · ${Math.round(renderScale * 100)}%`;
    resize();
  }
}

function animate(now) {
  requestAnimationFrame(animate);
  const delta = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;
  if (document.hidden) return;
  elapsed += delta;

  updateCamera(delta);
  material.uniforms.uTime.value = elapsed;
  composer.render();
  updatePerformance(now);

  if (firstFrame) {
    firstFrame = false;
    requestAnimationFrame(() => loadingScreen.classList.add('done'));
  }
}

function init() {
  try {
    setupRenderer();
    bindControls();
    bindCameraControls();
    bindTopActions();
    syncUI();
    window.addEventListener('resize', resize);
    document.addEventListener('fullscreenchange', resize);
    requestAnimationFrame(animate);
  } catch (error) {
    console.error(error);
    loadingScreen.querySelector('span').textContent = '无法初始化 WebGL';
    loadingScreen.querySelector('small').textContent = '请使用支持硬件加速的现代浏览器';
  }
}

init();
