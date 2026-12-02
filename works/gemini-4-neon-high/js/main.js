(function (global) {
  'use strict';

  const Gargantua = (global.Gargantua = global.Gargantua || {});

  function showError(msg) {
    const overlay = document.getElementById('webglError');
    const text = document.getElementById('webglErrorText');
    if (text) text.textContent = msg;
    if (overlay) overlay.classList.remove('hidden');
  }

  function bootstrap() {
    const canvas = document.getElementById('glCanvas');
    const state = Gargantua.createDefaultState();

    let renderer;
    try {
      renderer = new Gargantua.BlackHoleRenderer(canvas);
    } catch (err) {
      console.error(err);
      showError(err && err.message ? err.message : String(err));
      return;
    }

    let ui = null;
    const camera = new Gargantua.OrbitCamera(canvas, (rollDeg) => {
      if (ui) ui.syncRollFromCamera(rollDeg);
    });

    const handleResize = () => {
      renderer.resize(window.innerWidth, window.innerHeight, state);
    };

    const handleScreenshot = () => {
      // Render fresh frame immediately so preserveDrawingBuffer:false still captures cleanly
      renderer.render(simTime, camera, state);
      const link = document.createElement('a');
      link.download = `gargantua-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };

    ui = new Gargantua.UIController(state, camera, {
      onResizeNeeded: handleResize,
      onScreenshot: handleScreenshot,
    });

    window.addEventListener('resize', handleResize);
    handleResize();

    const computeTargetOffsetX = () => {
      const sidebarVisible =
        !document.body.classList.contains('sidebar-collapsed') &&
        !document.body.classList.contains('hud-hidden') &&
        window.innerWidth > 720;
      const sidebarW = window.innerWidth <= 780 ? 296 : 336;
      return sidebarVisible ? -0.5 * (sidebarW / Math.max(window.innerWidth, 1)) : 0.0;
    };

    let simTime = 0;
    let lastNow = performance.now();
    let fpsSmoothed = 60;
    let msSmoothed = 16.6;
    let lastHudUpdate = 0;
    let currentOffsetX = computeTargetOffsetX();

    function frame(now) {
      const rawDt = (now - lastNow) * 0.001;
      lastNow = now;
      const dt = Math.min(Math.max(rawDt, 0.0001), 0.1);

      if (!state.paused) {
        simTime += dt;
      }

      // Smoothly frame black hole centered in visible area left of sidebar when sidebar is open
      const targetOffsetX = computeTargetOffsetX();
      currentOffsetX += (targetOffsetX - currentOffsetX) * (1.0 - Math.exp(-dt * 9.0));
      state.screenOffsetX = currentOffsetX;

      camera.update(dt, state.autoOrbit && !state.paused, state.mass);
      renderer.render(simTime, camera, state);

      // Exponential moving average for smooth FPS telemetry
      const instMs = Math.max(rawDt * 1000, 0.1);
      const instFps = 1000 / instMs;
      msSmoothed += (instMs - msSmoothed) * 0.08;
      fpsSmoothed += (instFps - fpsSmoothed) * 0.08;

      if (now - lastHudUpdate > 160) {
        lastHudUpdate = now;
        ui.updateTelemetry(fpsSmoothed, msSmoothed, camera);
      }

      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);

    // Expose debug handle for inspection
    Gargantua.app = { state, camera, renderer, ui };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
