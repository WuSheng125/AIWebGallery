import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import './style.css';
import { createBlackHole } from './blackhole.js';
import { OrbitController } from './camera.js';
import { buildUI } from './ui.js';
import { DEFAULTS, QUALITY } from './params.js';

const params = { ...DEFAULTS };
const canvas = document.getElementById('scene');
const loading = document.getElementById('loading');
const fatal = document.getElementById('fatal');
const statusEl = document.getElementById('status');

function showFatal(msg) {
  fatal.hidden = false;
  fatal.querySelector('p').textContent = msg;
  loading.classList.add('done');
}

function gpuName(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    if (!raw) return 'WebGL2';
    let s = raw;
    const m = /^ANGLE \((.*)\)$/.exec(raw);
    if (m) {
      const parts = m[1].split(',').map((x) => x.trim());
      s = parts[1] || parts[0];
    }
    s = s.replace(/\s*(Direct3D|OpenGL|Vulkan|D3D\d+).*$/i, '').trim();
    return s || raw;
  } catch {
    return 'WebGL2';
  }
}

async function main() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    showFatal('当前浏览器或显卡不支持 WebGL2，无法渲染黑洞。请使用最新版 Chrome / Edge / Firefox，并确认已开启硬件加速。');
    throw err;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = params.exposure;

  const bh = createBlackHole(params, QUALITY[params.quality]);
  const orbit = new OrbitController(canvas);
  orbit.autoOrbit = params.autoOrbit;
  orbit.orbitSpeed = params.orbitSpeed;

  // 后处理：HDR -> 泛光 -> ACES 色调映射 + sRGB 输出
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(1);
  composer.addPass(new RenderPass(bh.scene, bh.camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), params.bloom, 0.6, 0.9);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const view = { w: 1, h: 1, dpr: 1, scale: params.renderScale };

  function updatePixAng() {
    const res = bh.uniforms.uResolution.value;
    bh.uniforms.uPixAng.value = (2 * bh.uniforms.uTanHalfFov.value) / res.y;
  }

  function applyScale() {
    const rw = Math.max(2, Math.round(view.w * view.dpr * view.scale));
    const rh = Math.max(2, Math.round(view.h * view.dpr * view.scale));
    composer.setSize(rw, rh);
    bh.uniforms.uResolution.value.set(rw, rh);
    updatePixAng();
    view.rw = rw;
    view.rh = rh;
  }

  function resize() {
    view.w = window.innerWidth;
    view.h = window.innerHeight;
    // 画布像素总量设上限（约 320 万），避免 4K / 高 DPI 屏幕上最终合成 pass 过重，由 CSS 放大
    const maxPixels = 3.2e6;
    view.dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(maxPixels / Math.max(view.w * view.h, 1)));
    renderer.setPixelRatio(view.dpr);
    renderer.setSize(view.w, view.h, false);
    applyScale();
  }
  window.addEventListener('resize', resize);
  resize();

  // WebGL 上下文丢失（显卡驱动重置 / 切换独显等）时给出提示，恢复后自动重载
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    showFatal('显卡渲染上下文已丢失，正在尝试恢复…若长时间无响应请刷新页面。');
  });
  canvas.addEventListener('webglcontextrestored', () => window.location.reload());

  // ---------------------------------------------------------------- UI 绑定
  function applyAll() {
    bh.syncFrom(params);
    bh.setQuality(QUALITY[params.quality]);
    bloomPass.strength = params.bloom;
    renderer.toneMappingExposure = params.exposure;
    orbit.autoOrbit = params.autoOrbit;
    orbit.orbitSpeed = params.orbitSpeed;
    if (!params.adaptive) view.scale = params.renderScale;
    else view.scale = Math.min(view.scale, params.renderScale);
    applyScale();
    perf.timer = 0;
  }

  function handleChange(key, value) {
    params[key] = value;
    // 内外半径互相约束，保证盘始终有宽度
    if (key === 'diskInner' && params.diskOuter < value + 0.5) params.diskOuter = Math.min(30, value + 0.5);
    if (key === 'diskOuter' && params.diskInner > value - 0.5) params.diskInner = Math.max(1.3, value - 0.5);
    applyAll();
    ui.refresh();
  }

  function applyPreset(preset) {
    if (preset.full) Object.assign(params, DEFAULTS, preset.params);
    else Object.assign(params, preset.params);
    orbit.setView(preset.camera);
    applyAll();
    ui.refresh();
  }

  function resetAll() {
    Object.assign(params, DEFAULTS);
    orbit.reset();
    applyAll();
    ui.refresh();
  }

  const ui = buildUI({ params, onChange: handleChange, onPreset: applyPreset, onReset: resetAll });

  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'BUTTON') return;
    switch (e.key.toLowerCase()) {
      case 'h':
        ui.toggleCollapsed();
        break;
      case 'r':
        orbit.reset();
        break;
      case ' ':
        e.preventDefault();
        params.autoOrbit = !params.autoOrbit;
        orbit.autoOrbit = params.autoOrbit;
        ui.refresh();
        break;
      default:
        break;
    }
  });

  // ---------------------------------------------------------------- 性能统计
  const gl = renderer.getContext();
  const gpuLabel = gpuName(gl);
  const perfPixel = new Uint8Array(4);
  const perf = { ema: 8, timer: 0, warmup: 0, fpsFrames: 0, fpsTimer: 0, fps: 0 };

  // 调试 / 自动化测试入口
  window.__gargantua = {
    params,
    view,
    perf,
    renderer,
    composer,
    bloomPass,
    orbit,
    bh,
    applyAll,
    setParams(patch) {
      Object.assign(params, patch);
      applyAll();
      ui.refresh();
    },
  };

  // 启动后的前几秒按实测 GPU 耗时自动选择合适的画质档位（仅从默认档位下调一次）
  function autoQuality() {
    if (params.quality !== DEFAULTS.quality) return;
    let target = null;
    if (perf.ema > 40) target = 'low';
    else if (perf.ema > 24) target = 'medium';
    if (!target) return;
    params.quality = target;
    bh.setQuality(QUALITY[target]);
    ui.refresh();
  }

  function adapt(gpuMs, realDt) {
    perf.ema = perf.ema * 0.9 + gpuMs * 0.1;
    perf.warmup += realDt;
    if (perf.warmup < 2.5) return;
    if (!perf.autoDone) {
      perf.autoDone = true;
      autoQuality();
    }
    if (!params.adaptive) return;
    perf.timer += realDt;
    if (perf.timer < 1) return;
    perf.timer = 0;
    const maxS = params.renderScale;
    if (perf.ema > 15 && view.scale > 0.3) {
      view.scale = Math.max(0.3, view.scale * 0.85);
      applyScale();
    } else if (perf.ema < 8 && view.scale < maxS - 1e-3) {
      view.scale = Math.min(maxS, view.scale * 1.08);
      applyScale();
    }
  }

  function updateStatus() {
    statusEl.textContent = `${perf.fps} FPS  ·  ${view.rw}×${view.rh}  ·  ${gpuLabel}`;
  }

  // ---------------------------------------------------------------- 主循环
  loading.querySelector('p').textContent = '正在编译黑洞着色器…';
  try {
    await renderer.compileAsync(bh.scene, bh.camera);
  } catch (err) {
    showFatal('着色器编译失败，请尝试更新显卡驱动或更换浏览器。');
    throw err;
  }

  let last = performance.now();
  let firstFrame = true;

  function frame(now) {
    requestAnimationFrame(frame);
    const realDt = Math.max((now - last) / 1000, 1e-4);
    const dt = Math.min(realDt, 0.1); // 切回后台等长帧不会让动画突然跳跃
    last = now;

    orbit.update(dt);
    orbit.applyTo(bh.uniforms);
    bh.uniforms.uTime.value += dt;

    // 渲染后立刻读取 1 个像素，强制等待 GPU 完成，从而得到真实的每帧 GPU 耗时
    const t0 = performance.now();
    composer.render();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, perfPixel);
    adapt(performance.now() - t0, realDt);

    perf.fpsFrames += 1;
    perf.fpsTimer += realDt;
    if (perf.fpsTimer >= 0.5) {
      perf.fps = Math.round(perf.fpsFrames / perf.fpsTimer);
      perf.fpsFrames = 0;
      perf.fpsTimer = 0;
      updateStatus();
    }

    if (firstFrame) {
      firstFrame = false;
      loading.classList.add('done');
    }
  }
  requestAnimationFrame(frame);
}

main();
