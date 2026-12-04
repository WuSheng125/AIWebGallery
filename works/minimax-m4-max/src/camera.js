// Orbit camera: drag to rotate around the black hole, wheel / pinch to zoom,
// right-drag or Shift+drag to roll. Values are damped for a smooth feel.

const DEG = Math.PI / 180;

export class OrbitCamera {
  constructor(dom, initial, onChange = () => {}) {
    this.dom = dom;
    this.onChange = onChange;
    this.target = { distance: 30, inclination: 84, azimuth: 0, roll: -8, ...initial };
    this.current = { ...this.target };
    this.minDistance = 4;
    this.maxDistance = 150;
    this.autoRotate = false;
    this.autoRotateSpeed = 5; // deg / s
    this.pointers = new Map();
    this.pinchDist = 0;
    this.velAz = 0;
    this.velInc = 0;
    this.lastMove = 0;
    this.dragging = false;

    dom.addEventListener('pointerdown', (e) => this._down(e));
    dom.addEventListener('pointermove', (e) => this._move(e));
    dom.addEventListener('pointerup', (e) => this._up(e));
    dom.addEventListener('pointercancel', (e) => this._up(e));
    dom.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('dblclick', () => this.reset());
  }

  reset() {
    this.target.distance = this.home.distance;
    this.target.inclination = this.home.inclination;
    this.target.roll = this.home.roll;
    this.velAz = 0;
    this.velInc = 0;
    this.onChange();
  }

  setHome(view) {
    this.home = { ...view };
  }

  setLimits(min, max) {
    this.minDistance = min;
    this.maxDistance = max;
    this.target.distance = Math.min(max, Math.max(min, this.target.distance));
  }

  _down(e) {
    this.dom.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey });
    this.dragging = true;
    this.velAz = 0;
    this.velInc = 0;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
    this.dom.classList.add('dragging');
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 1) {
      const roll = p.button === 2 || p.shift || e.shiftKey;
      if (roll) {
        this.target.roll = wrap180(this.target.roll + dx * 0.3);
      } else {
        // rotate with the scene: dragging right turns the camera to the left
        this.target.azimuth -= dx * 0.25;
        this.target.inclination = clamp(this.target.inclination - dy * 0.25, 1, 179);
        const now = performance.now();
        const dt = Math.max(1, now - this.lastMove);
        this.velAz = (-dx * 0.25) / dt * 1000;
        this.velInc = (-dy * 0.25) / dt * 1000;
        this.lastMove = now;
      }
      this.onChange();
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDist > 0 && d > 0) {
        this.target.distance = clamp(this.target.distance * (this.pinchDist / d), this.minDistance, this.maxDistance);
        this.onChange();
      }
      this.pinchDist = d;
    }
  }

  _up(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (performance.now() - this.lastMove > 80) {
      this.velAz = 0;
      this.velInc = 0;
    }
    if (this.pointers.size === 0) {
      this.dragging = false;
      this.dom.classList.remove('dragging');
    }
  }

  _wheel(e) {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 32 : 1;
    const delta = Math.max(-300, Math.min(300, e.deltaY * unit));
    this.target.distance = clamp(this.target.distance * Math.exp(delta * 0.0012), this.minDistance, this.maxDistance);
    this.onChange();
  }

  /** Advance inertia / auto-rotation and damp toward the target. */
  update(dt) {
    const t = this.target;
    const c = this.current;
    if (!this.dragging) {
      t.azimuth += this.velAz * dt;
      t.inclination = clamp(t.inclination + this.velInc * dt, 1, 179);
      const decay = Math.exp(-dt * 3.5);
      this.velAz *= decay;
      this.velInc *= decay;
      if (this.autoRotate) t.azimuth += this.autoRotateSpeed * dt;
    }
    const k = 1 - Math.exp(-dt * 16);
    c.distance += (t.distance - c.distance) * k;
    c.inclination += (t.inclination - c.inclination) * k;
    c.azimuth += (t.azimuth - c.azimuth) * k;
    // shortest path for the roll
    let dr = wrap180(t.roll - c.roll);
    c.roll = wrap180(c.roll + dr * k);
  }

  get theta() { return this.current.inclination * DEG; }
  get phi() { return this.current.azimuth * DEG; }
  get rollRad() { return this.current.roll * DEG; }
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function wrap180(v) {
  v = ((v + 180) % 360 + 360) % 360 - 180;
  return v;
}
