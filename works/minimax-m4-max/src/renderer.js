// Rendering pipeline: HDR scene pass (ray-traced black hole) → multi-scale bloom
// → filmic composite. Built on three.js; all passes are full-screen triangles.

import * as THREE from 'three';
import sceneFrag from './shaders/blackhole.frag.glsl';
import fullscreenVert from './shaders/fullscreen.vert.glsl';
import downFrag from './shaders/bloom_down.frag.glsl';
import upFrag from './shaders/bloom_up.frag.glsl';
import compositeFrag from './shaders/composite.frag.glsl';

const BLOOM_LEVELS = 6;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoiseTexture(size = 64, seed = 20240607) {
  const rand = mulberry32(seed);
  const data = new Uint8Array(size * size * size);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(rand() * 256);
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export class BlackHoleRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    renderer.autoClear = false;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setPixelRatio(1);
    this.renderer = renderer;

    // Half-float render targets need EXT_color_buffer_float (or the half-float
    // variant). Without them the scene is tone-mapped directly, without bloom.
    this.hdr = renderer.extensions.has('EXT_color_buffer_float')
      || renderer.extensions.has('EXT_color_buffer_half_float');

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(
      new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(geometry);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.camera = new THREE.Camera();

    const common = {
      glslVersion: THREE.GLSL3,
      vertexShader: fullscreenVert,
      depthTest: false,
      depthWrite: false,
    };

    this.sceneUniforms = {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTanHalfFov: { value: Math.tan((45 * Math.PI) / 360) },
      uCam: { value: new THREE.Vector3(30, 1.4, 0) },
      uCamPhi: { value: 0 },
      uA: { value: 0 },
      uSpin: { value: 0 },
      uMass: { value: 1 },
      uHorizon: { value: 2 },
      uDiskOn: { value: 1 },
      uDiskIn: { value: 6 },
      uDiskOut: { value: 20 },
      uDiskThick: { value: 0.035 },
      uDiskTemp: { value: 5000 },
      uDiskBright: { value: 6 },
      uDiskOpacity: { value: 3 },
      uDoppler: { value: 0.35 },
      uTurb: { value: 0.6 },
      uFlow: { value: 0 },
      uStarBright: { value: 1 },
      uStarDensity: { value: 1 },
      uGalaxy: { value: 1 },
      uEloc: { value: 1 },
      uMaxSteps: { value: 320 },
      uStepScale: { value: 0.08 },
      uSamples: { value: 1 },
      uExposure: { value: 1 },
      uNoise: { value: makeNoiseTexture() },
    };
    this.sceneMat = new THREE.RawShaderMaterial({
      ...common,
      fragmentShader: sceneFrag,
      uniforms: this.sceneUniforms,
      defines: this.hdr ? {} : { LDR_OUT: 1 },
    });

    this.downUniforms = {
      tSrc: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uUvScale: { value: new THREE.Vector2() },
      uKaris: { value: 0 },
    };
    this.downMat = new THREE.RawShaderMaterial({ ...common, fragmentShader: downFrag, uniforms: this.downUniforms });

    this.upUniforms = {
      tSrc: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uUvScale: { value: new THREE.Vector2() },
      uRadius: { value: 1 },
    };
    this.upMat = new THREE.RawShaderMaterial({
      ...common,
      fragmentShader: upFrag,
      uniforms: this.upUniforms,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });

    this.compUniforms = {
      tScene: { value: null },
      tBloom: { value: null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uBloom: { value: 0.12 },
      uBloomNorm: { value: 1 / BLOOM_LEVELS },
      uExposure: { value: 1 },
      uVignette: { value: 0.35 },
      uFrame: { value: 0 },
    };
    this.compMat = new THREE.RawShaderMaterial({ ...common, fragmentShader: compositeFrag, uniforms: this.compUniforms });

    this.sceneRT = null;
    this.mips = [];
    this.renderScale = 1;
    this.width = 1;
    this.height = 1;
    this.frame = 0;
  }

  /** Size of the canvas drawing buffer in device pixels. */
  setSize(width, height) {
    width = Math.max(2, Math.floor(width));
    height = Math.max(2, Math.floor(height));
    if (width === this.width && height === this.height && this.sceneRT) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    this._allocTargets();
  }

  setRenderScale(scale) {
    scale = Math.min(1, Math.max(0.2, scale));
    if (Math.abs(scale - this.renderScale) < 1e-3 && this.sceneRT) return;
    this.renderScale = scale;
    this._allocTargets();
  }

  get sceneWidth() { return this.sceneRT ? this.sceneRT.width : 0; }
  get sceneHeight() { return this.sceneRT ? this.sceneRT.height : 0; }

  _allocTargets() {
    if (this.sceneRT) this.sceneRT.dispose();
    for (const m of this.mips) m.dispose();
    this.mips = [];
    const w = Math.max(2, Math.round(this.width * this.renderScale));
    const h = Math.max(2, Math.round(this.height * this.renderScale));
    const opts = {
      type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, opts);
    let mw = w, mh = h;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      mw = Math.max(2, Math.round(mw / 2));
      mh = Math.max(2, Math.round(mh / 2));
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, opts));
    }
    this.sceneUniforms.uResolution.value.set(w, h);
  }

  _pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  render() {
    this.frame++;
    if (!this.hdr) {
      this._pass(this.sceneMat, null);
      return;
    }
    this._pass(this.sceneMat, this.sceneRT);

    // downsample chain
    const du = this.downUniforms;
    let src = this.sceneRT;
    for (let i = 0; i < this.mips.length; i++) {
      const dst = this.mips[i];
      du.tSrc.value = src.texture;
      du.uTexel.value.set(1 / src.width, 1 / src.height);
      du.uUvScale.value.set(1 / dst.width, 1 / dst.height);
      du.uKaris.value = i === 0 ? 1 : 0;
      this._pass(this.downMat, dst);
      src = dst;
    }
    // progressive upsample, accumulated additively into the larger mips
    const uu = this.upUniforms;
    for (let i = this.mips.length - 2; i >= 0; i--) {
      const s = this.mips[i + 1];
      const dst = this.mips[i];
      uu.tSrc.value = s.texture;
      uu.uTexel.value.set(1 / s.width, 1 / s.height);
      uu.uUvScale.value.set(1 / dst.width, 1 / dst.height);
      this._pass(this.upMat, dst);
    }
    // composite to the canvas
    const cu = this.compUniforms;
    cu.tScene.value = this.sceneRT.texture;
    cu.tBloom.value = this.mips[0].texture;
    cu.uResolution.value.set(this.width, this.height);
    cu.uFrame.value = this.frame % 1024;
    this._pass(this.compMat, null);
  }

  dispose() {
    if (this.sceneRT) this.sceneRT.dispose();
    for (const m of this.mips) m.dispose();
    this.sceneUniforms.uNoise.value.dispose();
    this.renderer.dispose();
  }
}
