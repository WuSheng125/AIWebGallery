(function (global) {
  'use strict';

  const Gargantua = (global.Gargantua = global.Gargantua || {});

  const SLIDER_BINDINGS = [
    { id: 'paramMass', valId: 'valMass', key: 'mass', fmt: (v) => v.toFixed(2) },
    { id: 'paramSpin', valId: 'valSpin', key: 'spin', fmt: (v) => v.toFixed(2) },
    { id: 'paramLensing', valId: 'valLensing', key: 'lensing', fmt: (v) => `${v.toFixed(2)}×` },
    { id: 'paramDoppler', valId: 'valDoppler', key: 'doppler', fmt: (v) => v.toFixed(2) },
    { id: 'paramTemp', valId: 'valTemp', key: 'temperature', fmt: (v) => `${Math.round(v)} K` },
    { id: 'paramDiskOuter', valId: 'valDiskOuter', key: 'diskOuter', fmt: (v) => `${v.toFixed(1)} r_s`, html: (v) => `${v.toFixed(1)} r<sub>s</sub>` },
    { id: 'paramDiskThick', valId: 'valDiskThick', key: 'diskThickness', fmt: (v) => v.toFixed(2) },
    { id: 'paramDiskDensity', valId: 'valDiskDensity', key: 'diskDensity', fmt: (v) => v.toFixed(2) },
    { id: 'paramTurbulence', valId: 'valTurbulence', key: 'turbulence', fmt: (v) => v.toFixed(2) },
    { id: 'paramSpeed', valId: 'valSpeed', key: 'speed', fmt: (v) => `${v.toFixed(2)}×` },
    { id: 'paramStars', valId: 'valStars', key: 'starBrightness', fmt: (v) => v.toFixed(2) },
    { id: 'paramNebula', valId: 'valNebula', key: 'nebulaStrength', fmt: (v) => v.toFixed(2) },
    { id: 'paramBloom', valId: 'valBloom', key: 'bloom', fmt: (v) => v.toFixed(2) },
    { id: 'paramAnamorphic', valId: 'valAnamorphic', key: 'anamorphic', fmt: (v) => v.toFixed(2) },
    { id: 'paramExposure', valId: 'valExposure', key: 'exposure', fmt: (v) => v.toFixed(2) },
    { id: 'paramRoll', valId: 'valRoll', key: 'rollDeg', fmt: (v) => `${Math.round(v)}°` },
    { id: 'paramResScale', valId: 'valResScale', key: 'resScale', fmt: (v) => `${v.toFixed(2)}×`, needsResize: true },
  ];

  class UIController {
    constructor(state, camera, callbacks) {
      this.state = state;
      this.camera = camera;
      this.callbacks = callbacks || {};

      this.els = {
        teleFps: document.getElementById('teleFps'),
        teleDist: document.getElementById('teleDist'),
        teleIsco: document.getElementById('teleIsco'),
        teleDilation: document.getElementById('teleDilation'),
        btnPlayPause: document.getElementById('btnPlayPause'),
        iconPause: document.getElementById('iconPause'),
        iconPlay: document.getElementById('iconPlay'),
        btnScreenshot: document.getElementById('btnScreenshot'),
        btnResetView: document.getElementById('btnResetView'),
        btnToggleHud: document.getElementById('btnToggleHud'),
        btnToggleSidebar: document.getElementById('btnToggleSidebar'),
        btnResetParams: document.getElementById('btnResetParams'),
        paramGrid: document.getElementById('paramGrid'),
        paramAutoOrbit: document.getElementById('paramAutoOrbit'),
      };

      this._bindSliders();
      this._bindToggles();
      this._bindPresets();
      this._bindQuality();
      this._bindCameraChips();
      this._bindToolbarAndKeys();
      this.syncAllFromState();
    }

    _updateValueLabel(binding, value) {
      const valEl = document.getElementById(binding.valId);
      if (!valEl) return;
      if (binding.html) {
        valEl.innerHTML = binding.html(value);
      } else {
        valEl.textContent = binding.fmt(value);
      }
    }

    _bindSliders() {
      for (const b of SLIDER_BINDINGS) {
        const input = document.getElementById(b.id);
        if (!input) continue;
        input.addEventListener('input', () => {
          const val = parseFloat(input.value);
          this.state[b.key] = val;
          this._updateValueLabel(b, val);

          if (b.key === 'rollDeg') {
            this.camera.setRollDeg(val);
          }
          if (b.needsResize && this.callbacks.onResizeNeeded) {
            this.callbacks.onResizeNeeded();
          }
        });
      }
    }

    _bindToggles() {
      this.els.paramGrid.addEventListener('change', (e) => {
        this.state.showGrid = e.target.checked;
      });
      this.els.paramAutoOrbit.addEventListener('change', (e) => {
        this.state.autoOrbit = e.target.checked;
      });
    }

    _bindPresets() {
      const buttons = document.querySelectorAll('#presetGrid .preset-btn');
      buttons.forEach((btn) => {
        btn.addEventListener('click', () => {
          const presetKey = btn.dataset.preset;
          this.applyBlackHolePreset(presetKey);
        });
      });
    }

    applyBlackHolePreset(presetKey) {
      const preset = Gargantua.BLACKHOLE_PRESETS[presetKey];
      if (!preset) return;
      Object.assign(this.state, preset, { preset: presetKey });
      this.camera.setRollDeg(preset.rollDeg);

      document.querySelectorAll('#presetGrid .preset-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.preset === presetKey);
      });
      this.syncAllFromState();
    }

    _bindQuality() {
      const buttons = document.querySelectorAll('#qualityTabs .q-btn');
      buttons.forEach((btn) => {
        btn.addEventListener('click', () => {
          const q = btn.dataset.quality;
          if (!Gargantua.QUALITY_PRESETS[q]) return;
          this.state.quality = q;
          buttons.forEach((b) => b.classList.toggle('active', b.dataset.quality === q));
          if (this.callbacks.onResizeNeeded) this.callbacks.onResizeNeeded();
        });
      });
    }

    _bindCameraChips() {
      document.querySelectorAll('#hudBottomLeft .chip-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const camName = btn.dataset.cam;
          this.camera.setPreset(camName);
        });
      });
    }

    _bindToolbarAndKeys() {
      this.els.btnPlayPause.addEventListener('click', () => this.togglePause());
      this.els.btnResetView.addEventListener('click', () => this.camera.setPreset('hero'));
      this.els.btnResetParams.addEventListener('click', () => {
        this.applyBlackHolePreset(this.state.preset || 'gargantua');
      });

      this.els.btnToggleSidebar.addEventListener('click', () => {
        const collapsed = document.body.classList.toggle('sidebar-collapsed');
        this.els.btnToggleSidebar.classList.toggle('active', !collapsed);
      });

      this.els.btnToggleHud.addEventListener('click', () => {
        const hidden = document.body.classList.toggle('hud-hidden');
        this.els.btnToggleHud.classList.toggle('active', hidden);
      });

      this.els.btnScreenshot.addEventListener('click', () => {
        if (this.callbacks.onScreenshot) this.callbacks.onScreenshot();
      });

      window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.code === 'Space') {
          e.preventDefault();
          this.togglePause();
        } else if (e.key === 'h' || e.key === 'H') {
          const hidden = document.body.classList.toggle('hud-hidden');
          this.els.btnToggleHud.classList.toggle('active', hidden);
        } else if (e.key === 'r' || e.key === 'R') {
          this.camera.setPreset('hero');
        }
      });
    }

    togglePause() {
      this.state.paused = !this.state.paused;
      this.els.iconPause.classList.toggle('hidden', this.state.paused);
      this.els.iconPlay.classList.toggle('hidden', !this.state.paused);
      this.els.btnPlayPause.classList.toggle('active', this.state.paused);
    }

    syncRollFromCamera(deg) {
      this.state.rollDeg = deg;
      const rollBinding = SLIDER_BINDINGS.find((b) => b.key === 'rollDeg');
      const input = document.getElementById('paramRoll');
      if (input) input.value = String(deg);
      if (rollBinding) this._updateValueLabel(rollBinding, deg);
    }

    syncAllFromState() {
      for (const b of SLIDER_BINDINGS) {
        const input = document.getElementById(b.id);
        const val = this.state[b.key];
        if (input && typeof val === 'number') {
          input.value = String(val);
          this._updateValueLabel(b, val);
        }
      }
      this.els.paramGrid.checked = Boolean(this.state.showGrid);
      this.els.paramAutoOrbit.checked = Boolean(this.state.autoOrbit);
    }

    updateTelemetry(fps, frameMs, camera) {
      const rs = this.state.mass;
      const distInRs = camera.distance / Math.max(rs, 0.01);
      const iscoInRs = Gargantua.Physics.computeIscoRadius(rs, this.state.spin) / Math.max(rs, 0.01);
      const dilation = Gargantua.Physics.computeTimeDilation(camera.distance, rs, this.state.spin);

      this.els.teleFps.textContent = `${Math.round(fps)} · ${frameMs.toFixed(1)}ms`;
      this.els.teleDist.innerHTML = `${distInRs.toFixed(1)} r<sub>s</sub>`;
      this.els.teleIsco.innerHTML = `${iscoInRs.toFixed(2)} r<sub>s</sub>`;
      this.els.teleDilation.textContent = `${dilation.toFixed(3)}×`;
    }
  }

  Gargantua.UIController = UIController;
})(window);
