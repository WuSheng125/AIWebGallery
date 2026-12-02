(function (global) {
  'use strict';

  const Gargantua = (global.Gargantua = global.Gargantua || {});

  class BlackHoleRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });

      if (!gl) {
        throw new Error('无法创建 WebGL 2.0 上下文。请使用支持 WebGL 2 的现代浏览器（Chrome / Edge / Firefox / Safari）。');
      }

      this.gl = gl;

      // Check HDR float framebuffer support (RGBA16F is linearly filterable in core WebGL2)
      this.extColorFloat = gl.getExtension('EXT_color_buffer_float');
      this.extColorHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
      this.useHDR = Boolean(this.extColorFloat || this.extColorHalfFloat);

      this.hdrInternalFormat = this.useHDR ? gl.RGBA16F : gl.RGBA8;
      this.hdrType = this.useHDR ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

      // Empty VAO for gl_VertexID fullscreen triangle
      this.emptyVao = gl.createVertexArray();

      // Compile shader programs
      const S = Gargantua.Shaders;
      this.progNoise = this._createProgram(S.FULLSCREEN_VS, S.NOISE_BAKE_FS, 'NoiseBake');
      this.progSky = this._createProgram(S.FULLSCREEN_VS, S.SKYBOX_BAKE_FS, 'SkyboxBake');
      this.progBH = this._createProgram(S.FULLSCREEN_VS, S.BLACKHOLE_FS, 'BlackHole');
      this.progBloomDown = this._createProgram(S.FULLSCREEN_VS, S.BLOOM_DOWNSAMPLE_FS, 'BloomDown');
      this.progBloomUp = this._createProgram(S.FULLSCREEN_VS, S.BLOOM_UPSAMPLE_FS, 'BloomUp');
      this.progAnam = this._createProgram(S.FULLSCREEN_VS, S.ANAMORPHIC_FS, 'Anamorphic');
      this.progComp = this._createProgram(S.FULLSCREEN_VS, S.COMPOSITE_FS, 'Composite');

      // Cache uniform locations
      this.uBH = this._getUniforms(this.progBH, [
        'uNoiseTex', 'uSkyCube', 'uResolution', 'uScreenOffset', 'uTime',
        'uCamPos', 'uCamRight', 'uCamUp', 'uCamForward', 'uTanHalfFov',
        'uMass', 'uSpin', 'uLensing', 'uDoppler', 'uHorizonRadius', 'uDiskInner',
        'uTemperature', 'uDiskOuter', 'uDiskThickness', 'uDiskDensity', 'uTurbulence', 'uSpeed',
        'uStarBrightness', 'uNebulaStrength', 'uShowGrid',
        'uMaxSteps', 'uStepScale', 'uDiskSubsteps',
      ]);
      this.uBloomDown = this._getUniforms(this.progBloomDown, ['uSrcTex', 'uTexelSize', 'uIsFirstPass', 'uThreshold']);
      this.uBloomUp = this._getUniforms(this.progBloomUp, ['uSrcTex', 'uTexelSize', 'uFilterRadius']);
      this.uAnam = this._getUniforms(this.progAnam, ['uSrcTex', 'uStep']);
      this.uComp = this._getUniforms(this.progComp, [
        'uSceneTex', 'uBloomTex', 'uAnamorphicTex',
        'uBloomIntensity', 'uAnamorphicIntensity', 'uExposure',
      ]);

      // Bake procedural noise texture & deep-space Milky Way cubemap once at startup
      this.noiseTex = this._bakeNoiseTexture(512);
      this.skyCube = this._bakeSkyCubemap(768);

      // Framebuffer state
      this.sceneTarget = null;
      this.bloomMipChain = [];
      this.anamA = null;
      this.anamB = null;
      this.sceneWidth = 0;
      this.sceneHeight = 0;
      this.canvasWidth = 0;
      this.canvasHeight = 0;
    }

    _compileShader(type, source, label) {
      const gl = this.gl;
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error(`Shader compile error [${label}]:\n${info}`);
      }
      return sh;
    }

    _createProgram(vsSrc, fsSrc, label) {
      const gl = this.gl;
      const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc, `${label}:VS`);
      const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc, `${label}:FS`);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const info = gl.getProgramInfoLog(prog);
        gl.deleteProgram(prog);
        throw new Error(`Program link error [${label}]:\n${info}`);
      }
      return prog;
    }

    _getUniforms(prog, names) {
      const gl = this.gl;
      const map = {};
      for (const name of names) {
        map[name] = gl.getUniformLocation(prog, name);
      }
      return map;
    }

    _createRenderTarget(width, height, internalFormat, type) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteTexture(tex);
        gl.deleteFramebuffer(fbo);
        return null;
      }

      return { fbo, tex, width, height };
    }

    _destroyRenderTarget(rt) {
      if (!rt) return;
      const gl = this.gl;
      gl.deleteFramebuffer(rt.fbo);
      gl.deleteTexture(rt.tex);
    }

    _bakeNoiseTexture(size) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, size, size);
      gl.useProgram(this.progNoise);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);

      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      return tex;
    }

    _bakeSkyCubemap(size) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);

      const fmt = this.hdrInternalFormat;
      const typ = this.hdrType;
      for (let face = 0; face < 6; face++) {
        gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, fmt, size, size, 0, gl.RGBA, typ, null);
      }
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, size, size);
      gl.useProgram(this.progSky);
      const uFaceLoc = gl.getUniformLocation(this.progSky, 'uFace');
      gl.bindVertexArray(this.emptyVao);

      for (let face = 0; face < 6; face++) {
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
          tex,
          0
        );
        gl.uniform1i(uFaceLoc, face);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);

      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      return tex;
    }

    resize(cssWidth, cssHeight, state) {
      const q = Gargantua.QUALITY_PRESETS[state.quality] || Gargantua.QUALITY_PRESETS.high;
      const dpr = Math.min(window.devicePixelRatio || 1, q.dprCap);
      const displayW = Math.max(1, Math.floor(cssWidth * dpr));
      const displayH = Math.max(1, Math.floor(cssHeight * dpr));

      if (this.canvas.width !== displayW || this.canvas.height !== displayH) {
        this.canvas.width = displayW;
        this.canvas.height = displayH;
      }
      this.canvasWidth = displayW;
      this.canvasHeight = displayH;

      const sW = Math.max(64, Math.floor(displayW * state.resScale));
      const sH = Math.max(64, Math.floor(displayH * state.resScale));
      const desiredBloomLevels = q.bloomLevels;

      if (
        sW === this.sceneWidth &&
        sH === this.sceneHeight &&
        this.bloomMipChain.length === desiredBloomLevels &&
        this.sceneTarget
      ) {
        return;
      }

      this._rebuildFramebuffers(sW, sH, desiredBloomLevels);
    }

    _rebuildFramebuffers(sW, sH, bloomLevels) {
      this._destroyRenderTarget(this.sceneTarget);
      for (const mip of this.bloomMipChain) this._destroyRenderTarget(mip);
      this._destroyRenderTarget(this.anamA);
      this._destroyRenderTarget(this.anamB);

      // If RGBA16F FBO unexpectedly fails on an unusual GPU, drop cleanly to RGBA8
      let rt = this._createRenderTarget(sW, sH, this.hdrInternalFormat, this.hdrType);
      if (!rt && this.useHDR) {
        this.useHDR = false;
        this.hdrInternalFormat = this.gl.RGBA8;
        this.hdrType = this.gl.UNSIGNED_BYTE;
        rt = this._createRenderTarget(sW, sH, this.hdrInternalFormat, this.hdrType);
      }

      this.sceneTarget = rt;
      this.sceneWidth = sW;
      this.sceneHeight = sH;

      this.bloomMipChain = [];
      let bw = sW;
      let bh = sH;
      for (let i = 0; i < bloomLevels; i++) {
        bw = Math.max(4, bw >> 1);
        bh = Math.max(4, bh >> 1);
        const mip = this._createRenderTarget(bw, bh, this.hdrInternalFormat, this.hdrType);
        if (mip) this.bloomMipChain.push(mip);
      }

      const aw = Math.max(16, sW >> 2);
      const ah = Math.max(16, sH >> 2);
      this.anamA = this._createRenderTarget(aw, ah, this.hdrInternalFormat, this.hdrType);
      this.anamB = this._createRenderTarget(aw, ah, this.hdrInternalFormat, this.hdrType);
    }

    render(timeSec, camera, state) {
      const gl = this.gl;
      if (!this.sceneTarget) return;

      const q = Gargantua.QUALITY_PRESETS[state.quality] || Gargantua.QUALITY_PRESETS.high;
      const horizonR = Gargantua.Physics.computeHorizonRadius(state.mass, state.spin);
      const iscoR = Gargantua.Physics.computeIscoRadius(state.mass, state.spin);
      // Artistic inner edge hugs Kerr ISCO while staying cleanly outside the horizon
      const diskInnerR = Math.max(horizonR * 1.15, iscoR * 0.88);

      gl.bindVertexArray(this.emptyVao);
      gl.disable(gl.BLEND);

      // ---------------------------------------------------------------------
      // Pass 1: Relativistic Geodesic Black Hole Raymarcher -> HDR Scene FBO
      // ---------------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneTarget.fbo);
      gl.viewport(0, 0, this.sceneWidth, this.sceneHeight);
      gl.useProgram(this.progBH);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
      gl.uniform1i(this.uBH.uNoiseTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.skyCube);
      gl.uniform1i(this.uBH.uSkyCube, 1);

      gl.uniform2f(this.uBH.uResolution, this.sceneWidth, this.sceneHeight);
      gl.uniform2f(this.uBH.uScreenOffset, state.screenOffsetX || 0.0, 0.0);
      gl.uniform1f(this.uBH.uTime, timeSec);

      gl.uniform3fv(this.uBH.uCamPos, camera.pos);
      gl.uniform3fv(this.uBH.uCamRight, camera.right);
      gl.uniform3fv(this.uBH.uCamUp, camera.up);
      gl.uniform3fv(this.uBH.uCamForward, camera.forward);
      gl.uniform1f(this.uBH.uTanHalfFov, camera.getTanHalfFov());

      gl.uniform1f(this.uBH.uMass, state.mass);
      gl.uniform1f(this.uBH.uSpin, state.spin);
      gl.uniform1f(this.uBH.uLensing, state.lensing);
      gl.uniform1f(this.uBH.uDoppler, state.doppler);
      gl.uniform1f(this.uBH.uHorizonRadius, horizonR);
      gl.uniform1f(this.uBH.uDiskInner, diskInnerR);

      gl.uniform1f(this.uBH.uTemperature, state.temperature);
      gl.uniform1f(this.uBH.uDiskOuter, state.diskOuter);
      gl.uniform1f(this.uBH.uDiskThickness, state.diskThickness);
      gl.uniform1f(this.uBH.uDiskDensity, state.diskDensity);
      gl.uniform1f(this.uBH.uTurbulence, state.turbulence);
      gl.uniform1f(this.uBH.uSpeed, state.speed);

      gl.uniform1f(this.uBH.uStarBrightness, state.starBrightness);
      gl.uniform1f(this.uBH.uNebulaStrength, state.nebulaStrength);
      gl.uniform1f(this.uBH.uShowGrid, state.showGrid ? 1.0 : 0.0);

      gl.uniform1i(this.uBH.uMaxSteps, q.maxSteps);
      gl.uniform1f(this.uBH.uStepScale, q.stepScale);
      gl.uniform1i(this.uBH.uDiskSubsteps, q.diskSubsteps);

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ---------------------------------------------------------------------
      // Pass 2: HDR Bloom Downsample Pyramid (with Karis average on level 0)
      // ---------------------------------------------------------------------
      gl.useProgram(this.progBloomDown);
      gl.uniform1i(this.uBloomDown.uSrcTex, 0);
      gl.uniform1f(this.uBloomDown.uThreshold, 0.72);

      let srcTex = this.sceneTarget.tex;
      let srcW = this.sceneWidth;
      let srcH = this.sceneHeight;

      for (let i = 0; i < this.bloomMipChain.length; i++) {
        const dst = this.bloomMipChain[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.width, dst.height);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.uniform2f(this.uBloomDown.uTexelSize, 1.0 / srcW, 1.0 / srcH);
        gl.uniform1i(this.uBloomDown.uIsFirstPass, i === 0 ? 1 : 0);

        gl.drawArrays(gl.TRIANGLES, 0, 3);

        srcTex = dst.tex;
        srcW = dst.width;
        srcH = dst.height;
      }

      // ---------------------------------------------------------------------
      // Pass 3: Wide Horizontal Anamorphic Streak (from Bloom Mip 1)
      // ---------------------------------------------------------------------
      const anamSrc = this.bloomMipChain[Math.min(1, this.bloomMipChain.length - 1)];
      gl.useProgram(this.progAnam);
      gl.uniform1i(this.uAnam.uSrcTex, 0);

      // Horizontal pass A
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.anamA.fbo);
      gl.viewport(0, 0, this.anamA.width, this.anamA.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, anamSrc.tex);
      gl.uniform2f(this.uAnam.uStep, 2.2 / this.anamA.width, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Horizontal pass B (wider cinema stretch)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.anamB.fbo);
      gl.viewport(0, 0, this.anamB.width, this.anamB.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.anamA.tex);
      gl.uniform2f(this.uAnam.uStep, 5.4 / this.anamB.width, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ---------------------------------------------------------------------
      // Pass 4: HDR Bloom Progressive Additive Tent Upsample
      // ---------------------------------------------------------------------
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.progBloomUp);
      gl.uniform1i(this.uBloomUp.uSrcTex, 0);
      gl.uniform1f(this.uBloomUp.uFilterRadius, 1.35);

      for (let i = this.bloomMipChain.length - 1; i > 0; i--) {
        const src = this.bloomMipChain[i];
        const dst = this.bloomMipChain[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.width, dst.height);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform2f(this.uBloomUp.uTexelSize, 1.0 / src.width, 1.0 / src.height);

        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      gl.disable(gl.BLEND);

      // ---------------------------------------------------------------------
      // Pass 5: Final Filmic Composite -> Screen
      // ---------------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvasWidth, this.canvasHeight);
      gl.useProgram(this.progComp);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
      gl.uniform1i(this.uComp.uSceneTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomMipChain[0].tex);
      gl.uniform1i(this.uComp.uBloomTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.anamB.tex);
      gl.uniform1i(this.uComp.uAnamorphicTex, 2);

      gl.uniform1f(this.uComp.uBloomIntensity, state.bloom);
      gl.uniform1f(this.uComp.uAnamorphicIntensity, state.anamorphic);
      gl.uniform1f(this.uComp.uExposure, state.exposure);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  Gargantua.BlackHoleRenderer = BlackHoleRenderer;
})(window);
