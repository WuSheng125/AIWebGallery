import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const WORLD_UP = new THREE.Vector3(0, 1, 0);

// 围绕黑洞的轨道相机：鼠标拖拽旋转、滚轮缩放、触摸双指缩放，带阻尼平滑与自动环绕
export class OrbitController {
  constructor(el) {
    this.el = el;
    this.home = { yaw: 0.65, pitch: 0.08, dist: 19 };
    this.yaw = this.home.yaw;
    this.pitch = this.home.pitch;
    this.dist = this.home.dist;
    this.tYaw = this.yaw;
    this.tPitch = this.pitch;
    this.tDist = this.dist;

    this.minDist = 3.5;
    this.maxDist = 70;
    this.autoOrbit = true;
    this.orbitSpeed = 0.5;
    this.resumeDelay = 1.5; // 用户操作后多久恢复自动环绕
    this.idle = 0;
    this.dragging = false;
    this.pointers = new Map();
    this.pinchDist = 0;

    this._pos = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._fwd = new THREE.Vector3();

    this.bind();
  }

  bind() {
    const el = this.el;
    el.style.touchAction = 'none';

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragging = this.pointers.size === 1;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        this.dragging = false;
      }
      this.idle = this.resumeDelay;
    });

    el.addEventListener('pointermove', (e) => {
      const pt = this.pointers.get(e.pointerId);
      if (!pt) return;
      const dx = e.clientX - pt.x;
      const dy = e.clientY - pt.y;
      pt.x = e.clientX;
      pt.y = e.clientY;

      if (this.pointers.size === 1 && this.dragging) {
        this.tYaw -= dx * 0.0045;
        this.tPitch = clamp(this.tPitch - dy * 0.0045, -1.5, 1.5);
        this.idle = this.resumeDelay;
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinchDist > 0 && d > 0) {
          this.tDist = clamp(this.tDist * (this.pinchDist / d), this.minDist, this.maxDist);
        }
        this.pinchDist = d;
        this.idle = this.resumeDelay;
      }
    });

    const end = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) this.dragging = false;
      this.pinchDist = 0;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);

    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.tDist = clamp(this.tDist * Math.exp(e.deltaY * 0.0012), this.minDist, this.maxDist);
        this.idle = this.resumeDelay;
      },
      { passive: false },
    );

    el.addEventListener('dblclick', () => this.reset());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  update(dt) {
    if (this.autoOrbit && !this.dragging) {
      if (this.idle > 0) this.idle -= dt;
      else this.tYaw += this.orbitSpeed * 0.1 * dt;
    }
    const k = 1 - Math.exp(-dt * 7);
    this.yaw += (this.tYaw - this.yaw) * k;
    this.pitch += (this.tPitch - this.pitch) * k;
    this.dist += (this.tDist - this.dist) * k;
  }

  reset() {
    this.setView(this.home);
  }

  setView({ yaw, pitch, dist } = {}) {
    if (yaw !== undefined) this.tYaw = yaw;
    if (pitch !== undefined) this.tPitch = pitch;
    if (dist !== undefined) this.tDist = dist;
    this.idle = this.resumeDelay;
  }

  // 把相机位姿写入 uniform（相机矩阵按 right / up / forward 列向量排列）
  applyTo(uniforms) {
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    this._pos.set(cp * Math.sin(this.yaw), sp, cp * Math.cos(this.yaw)).multiplyScalar(this.dist);
    this._fwd.copy(this._pos).multiplyScalar(-1).normalize();
    this._right.crossVectors(this._fwd, WORLD_UP).normalize();
    this._up.crossVectors(this._right, this._fwd);

    uniforms.uCamPos.value.copy(this._pos);
    uniforms.uCamBasis.value.set(
      this._right.x,
      this._up.x,
      this._fwd.x,
      this._right.y,
      this._up.y,
      this._fwd.y,
      this._right.z,
      this._up.z,
      this._fwd.z,
    );
    // 逃逸半径必须大于相机距离与盘外半径
    uniforms.uEscapeRadius.value = Math.max(this.dist, uniforms.uDiskOuter.value) + 4;
  }
}
