(function (global) {
  'use strict';

  const Gargantua = (global.Gargantua = global.Gargantua || {});

  const DEG2RAD = Math.PI / 180;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function normalize3(v) {
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  }

  function cross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  class OrbitCamera {
    constructor(canvas, onRollChanged) {
      this.canvas = canvas;
      this.onRollChanged = onRollChanged || null;

      const hero = Gargantua.CAMERA_PRESETS.hero;
      this.yaw = hero.yaw;
      this.pitch = hero.pitch;
      this.distance = hero.distance;
      this.rollDeg = hero.rollDeg;

      this.targetYaw = hero.yaw;
      this.targetPitch = hero.pitch;
      this.targetDistance = hero.distance;
      this.targetRollDeg = hero.rollDeg;

      this.fovDeg = 46;
      this.minDistance = 3.6;
      this.maxDistance = 42.0;

      // Drag state
      this.dragging = false;
      this.dragMode = 'orbit'; // 'orbit' | 'roll'
      this.lastX = 0;
      this.lastY = 0;
      this.activePointers = new Map();
      this.lastPinchDist = 0;

      // Computed basis vectors
      this.pos = [0, 0, this.distance];
      this.forward = [0, 0, -1];
      this.right = [1, 0, 0];
      this.up = [0, 1, 0];

      this._bindEvents();
      this._updateBasis();
    }

    setPreset(presetName) {
      const p = Gargantua.CAMERA_PRESETS[presetName];
      if (!p) return;
      // Keep yaw continuity (shortest angular turn)
      const twoPi = Math.PI * 2;
      let dy = (p.yaw - this.targetYaw) % twoPi;
      if (dy > Math.PI) dy -= twoPi;
      if (dy < -Math.PI) dy += twoPi;

      this.targetYaw += dy;
      this.targetPitch = p.pitch;
      this.targetDistance = p.distance;
      this.targetRollDeg = p.rollDeg;
      if (this.onRollChanged) this.onRollChanged(Math.round(this.targetRollDeg));
    }

    setRollDeg(deg) {
      this.targetRollDeg = clamp(deg, -90, 90);
    }

    update(dt, autoOrbit, massRs) {
      this.minDistance = Math.max(3.2, massRs * 3.4);
      this.targetDistance = clamp(this.targetDistance, this.minDistance, this.maxDistance);

      if (autoOrbit && !this.dragging) {
        this.targetYaw += dt * 0.085;
      }

      // Smooth exponential damping
      const k = 1.0 - Math.exp(-dt * 8.5);
      this.yaw += (this.targetYaw - this.yaw) * k;
      this.pitch += (this.targetPitch - this.pitch) * k;
      this.distance += (this.targetDistance - this.distance) * k;
      this.rollDeg += (this.targetRollDeg - this.rollDeg) * k;

      this._updateBasis();
    }

    getTanHalfFov() {
      return Math.tan(0.5 * this.fovDeg * DEG2RAD);
    }

    _updateBasis() {
      const cp = Math.cos(this.pitch);
      const sp = Math.sin(this.pitch);
      const cy = Math.cos(this.yaw);
      const sy = Math.sin(this.yaw);

      this.pos = [
        this.distance * cp * sy,
        this.distance * sp,
        this.distance * cp * cy,
      ];

      this.forward = normalize3([-this.pos[0], -this.pos[1], -this.pos[2]]);
      const worldUp = [0, 1, 0];
      const right0 = normalize3(cross3(this.forward, worldUp));
      const up0 = cross3(right0, this.forward);

      const roll = this.rollDeg * DEG2RAD;
      const cr = Math.cos(roll);
      const sr = Math.sin(roll);

      this.right = [
        right0[0] * cr + up0[0] * sr,
        right0[1] * cr + up0[1] * sr,
        right0[2] * cr + up0[2] * sr,
      ];
      this.up = [
        -right0[0] * sr + up0[0] * cr,
        -right0[1] * sr + up0[1] * cr,
        -right0[2] * sr + up0[2] * cr,
      ];
    }

    _bindEvents() {
      const el = this.canvas;

      el.addEventListener('contextmenu', (e) => e.preventDefault());

      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.activePointers.size === 1) {
          this.dragging = true;
          this.dragMode = (e.button === 2 || e.shiftKey) ? 'roll' : 'orbit';
          this.lastX = e.clientX;
          this.lastY = e.clientY;
        } else if (this.activePointers.size === 2) {
          const pts = Array.from(this.activePointers.values());
          this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        }
      });

      el.addEventListener('pointermove', (e) => {
        if (!this.activePointers.has(e.pointerId)) return;
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.activePointers.size === 2) {
          const pts = Array.from(this.activePointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          if (this.lastPinchDist > 0) {
            const ratio = this.lastPinchDist / Math.max(dist, 1);
            this.targetDistance = clamp(this.targetDistance * ratio, this.minDistance, this.maxDistance);
          }
          this.lastPinchDist = dist;
          return;
        }

        if (!this.dragging) return;
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;

        if (this.dragMode === 'roll') {
          this.targetRollDeg = clamp(this.targetRollDeg + dx * 0.28, -90, 90);
          if (this.onRollChanged) this.onRollChanged(Math.round(this.targetRollDeg));
        } else {
          // Rotate drag vector by camera roll so dragging feels intuitive even when rolled!
          const roll = this.rollDeg * DEG2RAD;
          const cr = Math.cos(roll);
          const sr = Math.sin(roll);
          const rdx = dx * cr - dy * sr;
          const rdy = dx * sr + dy * cr;

          this.targetYaw -= rdx * 0.0058;
          this.targetPitch = clamp(this.targetPitch + rdy * 0.0052, -1.52, 1.52);
        }
      });

      const endPointer = (e) => {
        this.activePointers.delete(e.pointerId);
        if (this.activePointers.size < 2) {
          this.lastPinchDist = 0;
        }
        if (this.activePointers.size === 0) {
          this.dragging = false;
        } else if (this.activePointers.size === 1) {
          const rem = Array.from(this.activePointers.values())[0];
          this.lastX = rem.x;
          this.lastY = rem.y;
        }
      };

      el.addEventListener('pointerup', endPointer);
      el.addEventListener('pointercancel', endPointer);

      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = Math.exp(e.deltaY * 0.00105);
        this.targetDistance = clamp(this.targetDistance * factor, this.minDistance, this.maxDistance);
      }, { passive: false });

      el.addEventListener('dblclick', () => {
        this.setPreset('hero');
      });
    }
  }

  Gargantua.OrbitCamera = OrbitCamera;
})(window);
