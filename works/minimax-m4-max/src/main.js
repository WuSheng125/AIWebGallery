// Application bootstrap: state, camera, sidebar, render loop, dynamic resolution.

import { BlackHoleRenderer } from './renderer.js';
import { OrbitCamera } from './camera.js';
import { Sidebar } from './ui.js';
import { DEFAULTS, PRESETS, QUALITY, RG_AU } from './params.js';
import { iscoRadius, horizonRadius, photonOrbitRadius } from './physics.js';

const DEG = Math.PI / 180;
const FLOW_RATE = 4; // disk pattern time (in M) per real second at rotation = 1
const TARGET_MS = 1000 / 60;

function fatal(message) {
  const box = document.getElementById('fatal');
  box.textContent = message;
  box.hidden = false;
}

/** Width of the Kerr shadow for an equatorial observer, in units of M. */
function shadowWidth(a) {
  if (Math.abs(a) < 1e-4) return 6 * Math.sqrt(3);
  const xi = (r) => -(r * r * (r - 3) + a * a * (r + 1)) / (a * (r - 1));
  return Math.abs(xi(photonOrbitRadius(a))) + Math.abs(xi(photonOrbitRadius(-a)));
}

function boot() {
  const app = document.getElementById('app');
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('view');
  const statsEl = document.getElementById('stats');

  const state = { ...DEFAULTS };

  let renderer;
  try {
    renderer = new BlackHoleRenderer(canvas);
  } catch (err) {
    fatal(`无法初始化 WebGL2：${err && err.message ? err.message : err}`);
    return;
  }

  const cam = new OrbitCamera(canvas, {
    distance: state.distance,
    inclination: state.inclination,
    azimuth: state.azimuth,
    roll: state.roll,
  });
  cam.setHome({ distance: DEFAULTS.distance, inclination: DEFAULTS.inclination, roll: DEFAULTS.roll });

  // --- dynamic resolution -----------------------------------------------------
  const drs = { scale: state.renderScale, cooldown: 1500, ceiling: 1, ceilingUntil: 0, lastUp: -1e9, warmup: 20 };

  function applyScale(s) {
    drs.scale = s;
    renderer.setRenderScale(s);
  }

  function updateDrs(dtMs, now) {
    if (drs.warmup > 0) { drs.warmup--; return; }
    if (!state.autoScale) return;
    drs.cooldown -= dtMs;
    if (drs.cooldown > 0) return;
    const cap = Math.min(state.renderScale, now < drs.ceilingUntil ? drs.ceiling : 1);
    if (perf.ema > TARGET_MS * 1.2 && drs.scale > 0.3) {
      const s = Math.max(0.3, drs.scale * Math.max(0.7, Math.sqrt(TARGET_MS / perf.ema)));
      if (now - drs.lastUp < 4000) {
        // the last increase was too much: do not retry it for a while
        drs.ceiling = s;
        drs.ceilingUntil = now + 20000;
      }
      applyScale(s);
      drs.cooldown = 900;
    } else if (perf.ema < TARGET_MS * 1.06 && drs.scale < cap - 1e-3) {
      applyScale(Math.min(cap, drs.scale * 1.1));
      drs.cooldown = 1800;
      drs.lastUp = now;
    }
  }

  // --- UI ---------------------------------------------------------------------
  const ui = new Sidebar(document.getElementById('sidebar'), state, {
    onChange: (key) => onParamChange(key),
    onPreset: (id) => applyPreset(id),
    onReset: () => applyPreset('gargantua'),
    onScreenshot: () => { pendingShot = true; },
  });

  function syncCameraLimits() {
    const M = RG_AU * state.mass;
    const min = Math.max(4, 2.4 * horizonRadius(state.spin) * M);
    cam.setLimits(min, 150);
    state.distance = cam.target.distance;
  }

  function onParamChange(key) {
    switch (key) {
      case 'distance': cam.target.distance = state.distance; break;
      case 'inclination': cam.target.inclination = state.inclination; break;
      case 'roll': cam.target.roll = state.roll; break;
      case 'autoRotate': cam.autoRotate = state.autoRotate; break;
      case 'mass':
      case 'spin':
        syncCameraLimits();
        break;
      case 'autoScale':
        drs.cooldown = 600;
        if (!state.autoScale) applyScale(state.renderScale);
        break;
      case 'renderScale':
        if (!state.autoScale) applyScale(state.renderScale);
        break;
      case 'quality':
        drs.warmup = 12;
        break;
      default:
        break;
    }
    ui.setActivePreset(null);
  }

  function applyPreset(id) {
    const preset = PRESETS.find((p) => p.id === id) || PRESETS[0];
    const keep = { autoScale: state.autoScale, renderScale: state.renderScale, quality: state.quality };
    Object.assign(state, DEFAULTS, preset.values, keep);
    cam.target.distance = state.distance;
    cam.target.inclination = state.inclination;
    cam.target.roll = state.roll;
    cam.autoRotate = state.autoRotate;
    cam.velAz = 0;
    cam.velInc = 0;
    syncCameraLimits();
    ui.sync();
    ui.setActivePreset(preset.id);
  }

  // camera → state (the camera owns these three values while the user drags)
  cam.onChange = () => {
    state.distance = cam.target.distance;
    state.inclination = cam.target.inclination;
    state.roll = cam.target.roll;
    ui.sync();
  };

  document.getElementById('toggle-sidebar').addEventListener('click', () => {
    app.classList.toggle('collapsed');
  });

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'h' || e.key === 'H') app.classList.toggle('collapsed');
    else if (e.key === ' ') {
      state.animate = !state.animate;
      ui.sync();
      e.preventDefault();
    } else if (e.key === 's' || e.key === 'S') pendingShot = true;
  });

  // --- sizing -----------------------------------------------------------------
  function resize() {
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setSize(rect.width * dpr, rect.height * dpr);
  }
  new ResizeObserver(resize).observe(stage);
  resize();
  syncCameraLimits();
  cam.current.distance = cam.target.distance;
  cam.current.inclination = cam.target.inclination;
  cam.current.roll = cam.target.roll;

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    fatal('WebGL 上下文丢失，请刷新页面。');
  });

  // --- per-frame uniforms -----------------------------------------------------
  let flow = 0;
  let pendingShot = false;

  function updateUniforms() {
    const u = renderer.sceneUniforms;
    const M = RG_AU * state.mass;
    const theta = cam.theta;
    const mu0 = Math.cos(theta);
    const r0 = cam.current.distance / M;
    const spin = state.spin;
    const lensing = state.lensing;
    const a = lensing ? spin : 0;
    const sig0 = r0 * r0 + a * a * mu0 * mu0;
    const rPlus = horizonRadius(spin);
    const inner = state.innerAuto ? iscoRadius(spin) : Math.max(state.diskInner / M, rPlus * 1.05);
    const outer = Math.max(state.diskOuter / M, inner * 1.1);
    const q = QUALITY[state.quality] || QUALITY.high;

    u.uCam.value.set(r0, theta, cam.rollRad);
    u.uCamPhi.value = cam.phi;
    u.uTanHalfFov.value = Math.tan((state.fov * DEG) / 2);
    u.uA.value = a;
    u.uSpin.value = spin;
    u.uMass.value = lensing ? 1 : 0;
    u.uHorizon.value = rPlus * 1.001;
    u.uEloc.value = lensing ? Math.sqrt(sig0 / (sig0 - 2 * r0)) : 1;
    u.uDiskOn.value = state.disk ? 1 : 0;
    u.uDiskIn.value = inner;
    u.uDiskOut.value = outer;
    u.uDiskThick.value = state.diskThick;
    u.uDiskTemp.value = state.diskTemp;
    u.uDiskBright.value = state.diskBright;
    u.uDiskOpacity.value = state.diskOpacity;
    u.uDoppler.value = state.doppler;
    u.uTurb.value = state.turbulence;
    u.uFlow.value = flow;
    u.uStarBright.value = state.starBright;
    u.uStarDensity.value = state.starDensity;
    u.uGalaxy.value = state.galaxy;
    u.uStepScale.value = q.step;
    u.uMaxSteps.value = q.maxSteps;
    u.uSamples.value = q.samples;
    u.uExposure.value = state.exposure;
    renderer.compUniforms.uBloom.value = state.bloom;
    renderer.compUniforms.uExposure.value = state.exposure;
  }

  // --- stats ------------------------------------------------------------------
  const perf = { ema: TARGET_MS, fps: 60, lastUi: 0 };

  function updateStats(now) {
    if (now - perf.lastUi < 250) return;
    perf.lastUi = now;
    const M = RG_AU * state.mass;
    const spin = state.spin;
    const rPlus = horizonRadius(spin);
    const isco = iscoRadius(spin);
    const w = renderer.sceneWidth, h = renderer.sceneHeight;
    statsEl.textContent = `${perf.fps.toFixed(0)} FPS · ${w}×${h}`;
    ui.setInfo([
      ['事件视界 r₊', `${rPlus.toFixed(3)} r_g · ${(rPlus * M).toFixed(2)} AU`],
      ['最内稳定圆轨道', `${isco.toFixed(3)} r_g · ${(isco * M).toFixed(2)} AU`],
      ['光子轨道', `${photonOrbitRadius(spin).toFixed(3)} r_g`],
      ['阴影直径', `≈ ${shadowWidth(spin).toFixed(2)} r_g`],
      ['观测距离', `${(cam.current.distance / M).toFixed(1)} r_g`],
      ['盘外半径', `${(state.diskOuter / M).toFixed(1)} r_g`],
      ['帧率', `${perf.fps.toFixed(0)} FPS · ${perf.ema.toFixed(1)} ms`],
      ['渲染分辨率', `${w} × ${h} (${Math.round(drs.scale * 100)}%)`],
    ]);
  }

  // --- main loop --------------------------------------------------------------
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dtMs = Math.min(250, Math.max(0.1, now - last));
    last = now;
    const dt = dtMs / 1000;
    cam.update(dt);
    if (state.animate) flow += dt * FLOW_RATE * state.rotation;
    updateUniforms();
    renderer.render();
    if (pendingShot) {
      pendingShot = false;
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `gargantua-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, 'image/png');
    }
    perf.ema += (dtMs - perf.ema) * 0.06;
    perf.fps = 1000 / perf.ema;
    updateDrs(dtMs, now);
    updateStats(now);
  }
  requestAnimationFrame(frame);

  // handle for automated tests and console tinkering
  window.__bh = { state, cam, renderer, drs, applyPreset, perf };
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
