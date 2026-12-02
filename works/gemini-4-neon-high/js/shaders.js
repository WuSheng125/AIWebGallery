(function (global) {
  'use strict';

  const Gargantua = (global.Gargantua = global.Gargantua || {});

  const FULLSCREEN_VS = `#version 300 es
  precision highp float;
  out vec2 vUv;
  void main() {
    vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    vUv = pos;
    gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
  }
  `;

  // =========================================================================
  // 1. Pre-baked Seamless 2D Tileable Noise Texture (512x512 RGBA8)
  //    R: Smooth multi-octave periodic fBm
  //    G: Ridged filamentary multifractal (Interstellar silky gas threads)
  //    B: High-frequency wispy turbulence
  //    A: Soft large-scale cloud density modulation
  // =========================================================================
  const NOISE_BAKE_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 fragColor;

  float hash21p(vec2 p, float period) {
    p = mod(p, period);
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float periodicValueNoise(vec2 uv, float period) {
    vec2 g = uv * period;
    vec2 i = floor(g);
    vec2 f = fract(g);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

    float a = hash21p(i + vec2(0.0, 0.0), period);
    float b = hash21p(i + vec2(1.0, 0.0), period);
    float c = hash21p(i + vec2(0.0, 1.0), period);
    float d = hash21p(i + vec2(1.0, 1.0), period);

    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbmPeriodic(vec2 uv, float basePeriod) {
    float sum = 0.0;
    float amp = 0.52;
    float p = basePeriod;
    for (int i = 0; i < 5; i++) {
      sum += amp * periodicValueNoise(uv, p);
      p *= 2.0;
      amp *= 0.5;
    }
    return clamp(sum, 0.0, 1.0);
  }

  float ridgedPeriodic(vec2 uv, float basePeriod) {
    float sum = 0.0;
    float amp = 0.54;
    float p = basePeriod;
    float weight = 1.0;
    for (int i = 0; i < 5; i++) {
      float n = periodicValueNoise(uv, p);
      float r = 1.0 - abs(2.0 * n - 1.0);
      r = r * r * weight;
      weight = clamp(r * 1.65, 0.25, 1.0);
      sum += amp * r;
      p *= 2.0;
      amp *= 0.48;
    }
    return clamp(sum, 0.0, 1.0);
  }

  void main() {
    // Domain-warped periodic noise for organic gas shear
    vec2 warp = vec2(
      fbmPeriodic(vUv + vec2(0.17, 0.43), 6.0),
      fbmPeriodic(vUv + vec2(0.71, 0.29), 6.0)
    ) - 0.5;

    float rSmooth = fbmPeriodic(vUv + warp * 0.09, 8.0);
    float gRidged = ridgedPeriodic(vUv + warp * 0.11, 8.0);
    float bFine   = fbmPeriodic(vUv * 2.0 + warp * 0.06, 16.0);
    float aCloud  = fbmPeriodic(vUv + vec2(0.37, 0.61), 4.0);

    fragColor = vec4(rSmooth, gRidged, bFine, aCloud);
  }
  `;

  // =========================================================================
  // 2. Pre-baked Deep-Space Milky Way & Nebula Cubemap (1024x1024 per face)
  // =========================================================================
  const SKYBOX_BAKE_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform int uFace;
  out vec4 fragColor;

  vec3 cubeFaceDir(int face, vec2 uv) {
    vec2 st = uv * 2.0 - 1.0;
    if (face == 0) return normalize(vec3( 1.0, -st.y, -st.x)); // +X
    if (face == 1) return normalize(vec3(-1.0, -st.y,  st.x)); // -X
    if (face == 2) return normalize(vec3( st.x,  1.0,  st.y)); // +Y
    if (face == 3) return normalize(vec3( st.x, -1.0, -st.y)); // -Y
    if (face == 4) return normalize(vec3( st.x, -st.y,  1.0)); // +Z
    return                normalize(vec3(-st.x, -st.y, -1.0)); // -Z
  }

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3D(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);

    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, u.x);
    float nx10 = mix(n010, n110, u.x);
    float nx01 = mix(n001, n101, u.x);
    float nx11 = mix(n011, n111, u.x);

    return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 6; i++) {
      v += a * noise3D(p);
      p = p * 2.04 + vec3(13.7, 7.1, 29.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = cubeFaceDir(uFace, vUv);

    // Tilted galactic coordinate frame so the Milky Way arches dramatically across the sky
    vec3 galUp = normalize(vec3(0.32, 0.84, -0.44));
    vec3 galFwd = normalize(cross(vec3(0.0, 1.0, 0.0), galUp));
    vec3 galRight = cross(galUp, galFwd);

    vec3 gDir = vec3(dot(dir, galRight), dot(dir, galUp), dot(dir, galFwd));
    float galLat = abs(gDir.y);

    // Galactic plane glow band + core bulge
    float bandWide = exp(-galLat * galLat * 14.0);
    float bandCore = exp(-galLat * galLat * 58.0);
    float bulge = pow(max(0.0, dot(dir, normalize(vec3(-0.62, 0.14, -0.77)))), 3.0);

    // Domain-warped nebula clouds & dark interstellar dust rifts
    vec3 q = gDir * 3.1;
    vec3 warp = vec3(
      fbm3(q + vec3(1.2, 4.7, 2.1)),
      fbm3(q + vec3(5.3, 1.9, 8.4)),
      fbm3(q + vec3(9.1, 6.2, 3.7))
    );
    float cloud = fbm3(gDir * 4.5 + warp * 1.45);
    float fineCloud = fbm3(gDir * 11.0 + warp * 1.1);
    float dustRift = fbm3(gDir * 7.2 + vec3(3.4, 8.1, 1.7) + warp * 1.2);

    // Carve dark molecular dust lanes right down the galactic equator
    float riftMask = smoothstep(0.40, 0.68, dustRift) * exp(-galLat * galLat * 85.0);
    float dustAtten = 1.0 - 0.82 * riftMask;

    // Color palette: deep cold slate-blue outer Milky Way, subtle warm golden-taupe core
    vec3 colOuter = vec3(0.032, 0.048, 0.088);
    vec3 colMid   = vec3(0.105, 0.125, 0.185);
    vec3 colWarm  = vec3(0.24, 0.17, 0.11);
    vec3 colDust  = vec3(0.08, 0.045, 0.025);

    vec3 nebula = vec3(0.0022, 0.0030, 0.0052); // Deep cosmic velvet floor
    nebula += colOuter * bandWide * smoothstep(0.25, 0.82, cloud) * 0.9;
    nebula += colMid * bandCore * smoothstep(0.32, 0.86, fineCloud) * 0.85;
    nebula += colWarm * (bandCore * 0.65 + bulge * 0.75) * smoothstep(0.30, 0.85, cloud) * 0.8;
    nebula *= dustAtten;
    nebula += colDust * riftMask * 0.25 * (0.4 + 0.6 * bulge);

    // Distant unresolved Milky Way star-dust shimmer
    float micro = pow(noise3D(dir * 160.0), 10.0) * (0.25 + 1.4 * bandCore) * dustAtten;
    nebula += vec3(0.75, 0.82, 1.0) * micro * 0.55;

    fragColor = vec4(nebula, 1.0);
  }
  `;

  // =========================================================================
  // 3. Main Relativistic Kerr/Schwarzschild Black Hole Raymarcher (HDR)
  // =========================================================================
  const BLACKHOLE_FS = `#version 300 es
  precision highp float;

  in vec2 vUv;
  out vec4 fragColor;

  uniform sampler2D uNoiseTex;
  uniform samplerCube uSkyCube;

  uniform vec2 uResolution;
  uniform vec2 uScreenOffset;
  uniform float uTime;

  // Camera
  uniform vec3 uCamPos;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform vec3 uCamForward;
  uniform float uTanHalfFov;

  // Black hole physics
  uniform float uMass;          // Schwarzschild radius r_s = 2M
  uniform float uSpin;          // Kerr dimensionless spin a_* in [0, 0.995]
  uniform float uLensing;       // Gravitational lensing strength [0..1.8]
  uniform float uDoppler;       // Relativistic Doppler beaming strength [0..1]
  uniform float uHorizonRadius; // Exact Kerr event horizon r_+
  uniform float uDiskInner;     // Exact prograde Kerr ISCO inner edge

  // Accretion disk
  uniform float uTemperature;   // Peak blackbody temperature in Kelvin
  uniform float uDiskOuter;     // Outer radius multiplier of r_s
  uniform float uDiskThickness; // Vertical flare thickness
  uniform float uDiskDensity;   // Luminosity & optical density multiplier
  uniform float uTurbulence;    // Filament contrast
  uniform float uSpeed;         // Keplerian orbital speed multiplier

  // Environment
  uniform float uStarBrightness;
  uniform float uNebulaStrength;
  uniform float uShowGrid;

  // Quality
  uniform int uMaxSteps;
  uniform float uStepScale;
  uniform int uDiskSubsteps;

  const float PI = 3.14159265359;
  const float TWO_PI = 6.28318530718;

  // Interleaved Gradient Noise (Jimenez 2014) for artifact-free sub-step jitter
  float ign(vec2 fragCoord) {
    return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
  }

  // Smooth linear-RGB Planck Blackbody radiation color (1000K .. 24000K)
  vec3 blackbodyLinear(float kelvin) {
    float t = clamp(kelvin, 1000.0, 24000.0) * 0.01;
    vec3 c;
    // Red
    if (t <= 66.0) {
      c.r = 1.0;
    } else {
      c.r = clamp(1.292936 * pow(t - 60.0, -0.13320476), 0.0, 1.0);
    }
    // Green
    if (t <= 66.0) {
      c.g = clamp(0.39008158 * log(max(t, 1.0)) - 0.63184144, 0.0, 1.0);
    } else {
      c.g = clamp(1.12989086 * pow(t - 60.0, -0.07551485), 0.0, 1.0);
    }
    // Blue
    if (t >= 66.0) {
      c.b = 1.0;
    } else if (t <= 19.0) {
      c.b = 0.0;
    } else {
      c.b = clamp(0.54320679 * log(max(t - 10.0, 1.0)) - 1.19625409, 0.0, 1.0);
    }
    // Convert perceptual sRGB curve into physical linear HDR space
    return pow(max(c, vec3(0.0)), vec3(2.2));
  }

  // Exact Kerr radial-equation Cartesian acceleration:
  // a(p) = -p * (c2 / r^4 + c3 / r^5 - c4 / r^6)
  // Reproduces the exact Schwarzschild & Kerr Boyer-Lindquist radial potential R(r)!
  vec3 geodesicAccel(vec3 p, float c2, float c3, float c4) {
    float r2 = max(dot(p, p), 1e-4);
    float ir = inversesqrt(r2);
    float ir2 = ir * ir;
    float ir4 = ir2 * ir2;
    return -p * (ir4 * (c2 + c3 * ir - c4 * ir2));
  }

  // Cube-projected cell-based anti-aliased pinpoint star layer (ZERO polar pinching!)
  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  void dirToCubeUV(vec3 d, out float faceId, out vec2 uv) {
    vec3 ad = abs(d);
    if (ad.x >= ad.y && ad.x >= ad.z) {
      faceId = d.x > 0.0 ? 0.0 : 1.0;
      uv = vec2(d.x > 0.0 ? -d.z : d.z, -d.y) / ad.x;
    } else if (ad.y >= ad.x && ad.y >= ad.z) {
      faceId = d.y > 0.0 ? 2.0 : 3.0;
      uv = vec2(d.x, d.y > 0.0 ? d.z : -d.z) / ad.y;
    } else {
      faceId = d.z > 0.0 ? 4.0 : 5.0;
      uv = vec2(d.z > 0.0 ? d.x : -d.x, -d.y) / ad.z;
    }
    uv = uv * 0.5 + 0.5;
  }

  vec3 starLayer(float faceId, vec2 faceUv, float cells, float densityThresh, float radiusScale, float intensityScale, float fwBase) {
    vec2 grid = faceUv * cells;
    vec2 cellId = floor(grid);
    vec2 cellLocal = fract(grid);

    vec3 rnd = hash33(vec3(cellId, faceId * 17.3 + cells * 0.13));
    if (rnd.z < densityThresh) return vec3(0.0);

    // Keep star center safely inside [0.22, 0.78] so it never clips cell edges
    vec2 starPos = mix(vec2(0.22), vec2(0.78), rnd.xy);
    float dist = length(cellLocal - starPos);

    // Power-law astrophysical magnitude distribution (mostly delicate faint pinpoints, few bright hero stars)
    float magRand = (rnd.z - densityThresh) / (1.0 - densityThresh);
    float magPow = pow(magRand, 5.2);
    float radius = mix(0.012, 0.044, magPow) * radiusScale;

    // Anti-aliasing footprint from screen derivatives (prevents shimmering & huge lensed streaks)
    float fw = clamp(fwBase * cells, 0.005, 0.22);
    float core = smoothstep(radius + fw * 1.15, max(0.0, radius * 0.2 - fw * 0.35), dist);
    float halo = exp(-dist * dist / max(0.00025, (radius * 2.0 + fw * 0.8) * (radius * 2.0 + fw * 0.8))) * 0.22 * magPow;

    // Strict energy conservation under extreme gravitational distortion near the photon sphere
    float energyNorm = clamp((radius * radius) / (radius * radius + 0.85 * fw * fw), 0.04, 1.0);
    float lum = (core * 1.25 + halo) * mix(0.09, 2.6, magPow) * intensityScale * energyNorm;

    // Realistic stellar blackbody color distribution (O/B blue, A white, G pale gold, K/M warm amber)
    float tempRand = fract(rnd.x * 37.7 + rnd.y * 19.3);
    float starTemp = mix(3400.0, 15000.0, pow(tempRand, 1.75));
    vec3 starCol = mix(vec3(1.0), blackbodyLinear(starTemp), 0.68);

    return starCol * lum;
  }

  vec3 sampleSpace(vec3 dir, float deflectionAngle) {
    vec3 sky = texture(uSkyCube, dir).rgb * uNebulaStrength;

    // Analytical multi-scale crisp pinpoint stars
    float faceId;
    vec2 faceUv;
    dirToCubeUV(dir, faceId, faceUv);
    float fwDir = min(length(fwidth(dir)), 0.055);
    float fwUv = fwDir * 0.55;

    vec3 stars = vec3(0.0);
    stars += starLayer(faceId, faceUv, 52.0,  0.90, 0.92, 1.25, fwUv); // Crisp hero stars
    stars += starLayer(faceId, faceUv, 112.0, 0.84, 0.84, 0.62, fwUv); // Mid-magnitude stars
    stars += starLayer(faceId, faceUv, 225.0, 0.78, 0.78, 0.28, fwUv); // Deep faint stars

    // Subtle boost of stars along Milky Way plane
    vec3 galUp = normalize(vec3(0.32, 0.84, -0.44));
    float galBand = exp(-pow(dot(dir, galUp), 2.0) * 14.0);
    stars *= (0.82 + 0.65 * galBand);

    sky += stars * uStarBrightness;

    // Optional celestial coordinate grid to visualize spacetime curvature & Einstein rings!
    if (uShowGrid > 0.5) {
      float lon = atan(dir.z, dir.x) / PI;
      float lat = asin(clamp(dir.y, -1.0, 1.0)) / (0.5 * PI);
      vec2 gCoord = vec2(lon * 12.0, lat * 6.0);
      vec2 gFrac = abs(fract(gCoord + 0.5) - 0.5);
      vec2 gFw = max(fwidth(gCoord), vec2(0.004));
      float lineLon = 1.0 - smoothstep(0.0, min(gFw.x * 1.4, 0.25), gFrac.x);
      float lineLat = 1.0 - smoothstep(0.0, min(gFw.y * 1.4, 0.25), gFrac.y);
      float gridMask = max(lineLon * (1.0 - abs(dir.y) * 0.7), lineLat);
      float einsteinGlow = smoothstep(0.45, 2.2, deflectionAngle);
      vec3 gridCol = mix(vec3(0.18, 0.45, 0.75), vec3(1.0, 0.72, 0.32), einsteinGlow);
      sky += gridCol * gridMask * (0.28 + 0.55 * einsteinGlow);
    }

    return sky;
  }

  // Evaluate volumetric emission & absorption of the Interstellar Gargantua accretion disk
  void sampleAccretionDisk(
    vec3 pos,
    vec3 rayDir,
    float rIn,
    float rOut,
    float ds,
    inout vec3 radiance,
    inout float transmittance
  ) {
    float rCyl = length(pos.xz);
    if (rCyl < rIn * 0.94 || rCyl > rOut * 1.04) return;

    float tR = clamp((rCyl - rIn) / max(rOut - rIn, 0.5), 0.0, 1.0);

    // Flared vertical half-height profile: sleek relativistic inner disk, gracefully flared outer skirt
    float hLocal = uDiskThickness * uMass * (0.10 + 0.88 * pow(tR, 0.68) * (1.0 - 0.30 * tR));
    float yNorm = pos.y / max(hLocal, 0.012);
    float y2 = yNorm * yNorm;
    if (y2 > 6.0) return;

    // Radial & vertical density envelopes
    float innerFade = smoothstep(0.0, 0.048, tR);
    float outerFade = pow(clamp(1.0 - tR, 0.0, 1.0), 1.85);
    float vertFade  = exp(-2.75 * y2);

    // Seamless cylindrical logarithmic-spiral coordinates (ZERO seam at +-PI!)
    float angle = atan(pos.z, pos.x);
    float logR = log(max(rCyl / max(rIn, 0.15), 0.1));

    // Differential Keplerian orbital velocity
    float omega = pow(max(rCyl / max(uMass * 2.2, 0.5), 0.32), -1.35);
    float baseRot = uTime * uSpeed * 0.28;

    // Dual-phase flow blending: continuous differential shear forever with zero wind-up aliasing!
    float cycle = uTime * uSpeed * 0.115;
    float ph1 = fract(cycle);
    float ph2 = fract(cycle + 0.5);
    float w1 = 1.0 - abs(2.0 * ph1 - 1.0);
    float w2 = 1.0 - w1;

    float shearAmp = omega * 1.25;
    float spiral = logR * 3.15;

    float u1 = (angle - baseRot - shearAmp * (ph1 - 0.5) - spiral) / TWO_PI;
    float u2 = (angle - baseRot - shearAmp * (ph2 - 0.5) - spiral) / TWO_PI;

    // Sample pre-baked 4-channel tileable noise with integer angular frequencies -> seamless!
    vec4 n1A = texture(uNoiseTex, vec2(u1 * 1.0, logR * 2.1 + yNorm * 0.04));
    vec4 n2A = texture(uNoiseTex, vec2(u2 * 1.0, logR * 2.1 + yNorm * 0.04));
    vec4 nCoarse = n1A * w1 + n2A * w2;

    vec4 n1B = texture(uNoiseTex, vec2(u1 * 3.0 + 0.31, logR * 5.2 - yNorm * 0.07));
    vec4 n2B = texture(uNoiseTex, vec2(u2 * 3.0 + 0.31, logR * 5.2 - yNorm * 0.07));
    vec4 nDetail = n1B * w1 + n2B * w2;

    // High-contrast Interstellar concentric gaseous ribbons & dark orbital gaps
    float ringWave1 = 0.5 + 0.5 * sin(logR * 22.0 + nCoarse.r * 3.8);
    float ringWave2 = 0.5 + 0.5 * sin(logR * 48.0 - nDetail.b * 4.6);
    float ringWave3 = 0.5 + 0.5 * sin(logR * 9.5 + nCoarse.a * 2.5);
    float concentricBands = mix(0.22, 1.48, pow(ringWave1 * 0.55 + ringWave2 * 0.30 + ringWave3 * 0.15, 1.35));

    // Silky sheared spiral plasma filaments (high contrast ridged noise!)
    float ridged = pow(clamp(nCoarse.g * 0.58 + nDetail.g * 0.42, 0.0, 1.0), 1.35);
    float spiralStreaks = mix(0.28, 1.65, ridged);
    float fineWisp = mix(0.45, 1.42, nDetail.b);

    float rawStructure = clamp(concentricBands * spiralStreaks * fineWisp, 0.03, 3.2);
    float structure = mix(1.0, rawStructure, clamp(uTurbulence, 0.0, 1.4));

    // Crisp incandescent inner hot rim right outside ISCO
    float innerHotRim = exp(-tR * 12.5) * 1.35;

    // Optical density (luminous gas + darker cool equatorial dust bands)
    float baseDensity = innerFade * outerFade * vertFade;
    float plasmaDensity = baseDensity * (0.14 + 1.18 * structure + innerHotRim * 0.55);

    // Dramatic dark-amber dust gaps along the midplane & outer disk that carve silhouetted depth
    float dustMask = smoothstep(0.14, 0.58, tR) * exp(-5.2 * y2) * smoothstep(0.30, 0.74, 1.0 - ridged * 0.85);
    float opacity = (plasmaDensity * 0.95 + baseDensity * dustMask * 1.75) * uDiskDensity;

    if (opacity < 1e-4) return;

    // Physical radial blackbody temperature profile (creamy gold inner -> rich amber -> deep copper outer)
    float radTempFactor = pow(max(rIn / max(rCyl, rIn * 0.9), 0.05), 0.60);
    // Hot bright filaments glow whiter-gold; dark gaps & dust lanes drop to rich ember orange
    float localTempMod = mix(0.58, 1.24, clamp(ridged * 0.78 + concentricBands * 0.18 + innerHotRim * 0.25, 0.0, 1.0));
    localTempMod *= (1.0 - 0.36 * dustMask);
    float tempEmit = uTemperature * (0.32 + 0.92 * radTempFactor) * localTempMod;

    // Relativistic Keplerian velocity & Doppler beaming + gravitational redshift
    float rInM = max(rCyl / (0.5 * uMass), 1.08);
    float beta = clamp(1.0 / (sqrt(rInM) + uSpin / rInM), 0.0, 0.76);
    vec3 gasVelDir = normalize(vec3(pos.z, 0.0, -pos.x));
    float cosTheta = dot(-rayDir, gasVelDir);
    float gammaInv = sqrt(max(0.08, 1.0 - beta * beta));
    float dopplerRaw = gammaInv / max(0.22, 1.0 - beta * cosTheta);
    float gravRedshift = sqrt(clamp(1.0 - (uMass * uLensing) / max(rCyl, uMass * 1.06), 0.14, 1.0));

    float gFactor = mix(1.0, dopplerRaw * mix(1.0, gravRedshift, 0.42), uDoppler);
    float tempObs = tempEmit * pow(clamp(gFactor, 0.38, 2.25), 0.80);
    // Softly compress extreme peak boost so left wing preserves rich golden silk filaments instead of clipping white
    float beamIntensity = pow(clamp(gFactor, 0.28, 2.25), 2.85);

    vec3 bbCol = blackbodyLinear(tempObs);
    float radialLum = pow(max(1.0 - tR, 0.0), 1.15) * (0.55 + 1.32 * radTempFactor) + innerHotRim * 0.92;
    float emissivity = plasmaDensity * radialLum * beamIntensity * uDiskDensity * 1.48;
    emissivity *= (1.0 - 0.72 * dustMask);

    vec3 emission = bbCol * emissivity;

    // Energy-conserving homogeneous slab step (emission + Beer-Lambert self-absorption)
    float dTau = opacity * ds * 1.05;
    float alpha = 1.0 - exp(-dTau);
    vec3 stepLight = emission * (dTau > 1e-4 ? (alpha / opacity) : (ds * 1.05));

    radiance += transmittance * stepLight;
    transmittance *= (1.0 - alpha);
  }

  void main() {
    float aspect = uResolution.x / uResolution.y;
    vec2 ndc = (vUv - uScreenOffset) * 2.0 - 1.0;
    ndc.x *= aspect;

    vec3 initDir = normalize(uCamForward + ndc.x * uTanHalfFov * uCamRight + ndc.y * uTanHalfFov * uCamUp);

    // Effective metric parameters scaled by uLensing (0 = flat space comparison, 1 = real GR)
    float rsEff = uMass * uLensing;
    float aEff = 0.5 * uMass * uSpin * uLensing;
    float aEff2 = aEff * aEff;
    float rHor = uHorizonRadius;
    float rIn = uDiskInner;
    float rOut = max(uDiskOuter * uMass, rIn + 1.5 * uMass);

    // Initialize ray with exact static-observer local tetrad velocity
    vec3 p = uCamPos;
    float r0 = length(p);
    vec3 rHat0 = p / max(r0, 1e-4);
    vec3 dRad = dot(initDir, rHat0) * rHat0;
    vec3 dTan = initDir - dRad;
    float metric0 = clamp(1.0 - rsEff / max(r0, rHor * 1.12) + aEff2 / max(r0 * r0, 0.01), 0.14, 1.5);
    vec3 v = dRad + dTan * inversesqrt(metric0);

    // Precompute conserved geodesic constants ONCE per ray!
    vec3 hVec = cross(p, v);
    float h2 = dot(hVec, hVec);
    float lz = -hVec.y;
    float qCarter = max(0.0, h2 - lz * lz);

    float c2 = aEff2;
    float c3 = 1.5 * rsEff * ((lz - aEff) * (lz - aEff) + qCarter);
    float c4 = 2.0 * aEff2 * qCarter;

    float diskMaxH = uDiskThickness * uMass * 2.25;
    float rEscape = max(44.0 * uMass, r0 * 1.42 + 12.0);
    bool trackGrid = (uShowGrid > 0.5);

    vec3 radiance = vec3(0.0);
    float transmittance = 1.0;
    bool hitHorizon = false;
    float totalDeflection = 0.0;

    float jitter = ign(gl_FragCoord.xy);
    vec3 prevDirNorm = trackGrid ? normalize(v) : vec3(0.0);

    for (int i = 0; i < 300; i++) {
      if (i >= uMaxSteps) break;

      float r = length(p);

      // Event horizon capture check
      if (r <= rHor * 1.012) {
        hitHorizon = true;
        break;
      }

      // Escape to flat space check
      if (r > rEscape && dot(p, v) > 0.0) {
        break;
      }

      // Early exit if disk has become fully opaque
      if (transmittance < 0.005) {
        break;
      }

      float vLen = length(v);

      // Deterministic adaptive step size (NO jitter on geodesic -> glass-smooth photon ring!)
      float farBoost = (r > rOut * 1.25) ? 1.45 : 1.0;
      float ds = r * uStepScale * farBoost;
      float nearHorizonDs = max(0.026 * uMass, (r - rHor * 0.94) * 0.24);
      ds = min(ds, nearHorizonDs);

      bool nearDiskRadial = (r > rIn * 0.72 && r < rOut * 1.12);
      bool inDiskZone = nearDiskRadial && (abs(p.y) < diskMaxH * 1.65);
      if (inDiskZone) {
        float diskDs = max(0.042 * uMass, uDiskThickness * uMass * 0.56);
        ds = min(ds, diskDs);
      } else if (nearDiskRadial && abs(p.y) < diskMaxH * 4.2) {
        ds = min(ds, max(abs(p.y) * 0.55, 0.085 * uMass));
      }

      float dt = ds / max(vLen, 0.35);

      // 4th-order Runge-Kutta (RK4) step for exact null geodesic trajectory
      vec3 k1p = v;
      vec3 k1v = geodesicAccel(p, c2, c3, c4);

      vec3 p2 = p + 0.5 * dt * k1p;
      vec3 v2 = v + 0.5 * dt * k1v;
      vec3 k2p = v2;
      vec3 k2v = geodesicAccel(p2, c2, c3, c4);

      vec3 p3 = p + 0.5 * dt * k2p;
      vec3 v3 = v + 0.5 * dt * k2v;
      vec3 k3p = v3;
      vec3 k3v = geodesicAccel(p3, c2, c3, c4);

      vec3 p4 = p + dt * k3p;
      vec3 v4 = v + dt * k3v;
      vec3 k4p = v4;
      vec3 k4v = geodesicAccel(p4, c2, c3, c4);

      vec3 pNext = p + (dt / 6.0) * (k1p + 2.0 * k2p + 2.0 * k3p + k4p);
      vec3 vNext = v + (dt / 6.0) * (k1v + 2.0 * k2v + 2.0 * k3v + k4v);

      vec3 seg = pNext - p;
      float segLen = length(seg);
      vec3 midP = 0.5 * (p + pNext);
      if (length(midP) <= rHor * 1.008 || length(pNext) <= rHor * 1.012) {
        if (inDiskZone || (p.y * pNext.y <= 0.0 && nearDiskRadial)) {
          sampleAccretionDisk(midP, seg / max(segLen, 1e-5), rIn, rOut, segLen * 0.5, radiance, transmittance);
        }
        hitHorizon = true;
        break;
      }

      if (trackGrid) {
        vec3 nextDirNorm = normalize(vNext);
        totalDeflection += acos(clamp(dot(prevDirNorm, nextDirNorm), -1.0, 1.0));
        prevDirNorm = nextDirNorm;
      }

      bool crossedPlane = (p.y * pNext.y <= 0.0);
      bool segNearDisk = inDiskZone || (crossedPlane && nearDiskRadial) ||
                         (length(pNext) > rIn * 0.72 && length(pNext) < rOut * 1.12 && abs(pNext.y) < diskMaxH * 1.5);

      if (segNearDisk && segLen > 1e-5) {
        vec3 segDir = seg / segLen;
        int subN = max(1, uDiskSubsteps);
        float subDs = segLen / float(subN);
        for (int s = 0; s < 3; s++) {
          if (s >= subN) break;
          // Jitter strictly inside disk sub-steps -> silky volume with zero photon-ring edge noise!
          float f = (float(s) + jitter) / float(subN);
          vec3 samplePos = mix(p, pNext, f);
          if (abs(samplePos.y) <= diskMaxH * 1.35) {
            sampleAccretionDisk(samplePos, segDir, rIn, rOut, subDs, radiance, transmittance);
          }
        }
      }

      p = pNext;
      v = vNext;
    }

    if (!hitHorizon) {
      vec3 finalDir = normalize(v);
      vec3 bg = sampleSpace(finalDir, totalDeflection);
      radiance += transmittance * bg;
    }

    radiance = min(radiance, vec3(28.0));
    fragColor = vec4(max(radiance, vec3(0.0)), 1.0);
  }
  `;

  // =========================================================================
  // 4. HDR Bloom Pyramid (Jimenez 2014 13-tap Downsample w/ Karis Average)
  // =========================================================================
  const BLOOM_DOWNSAMPLE_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 fragColor;

  uniform sampler2D uSrcTex;
  uniform vec2 uTexelSize;
  uniform int uIsFirstPass;
  uniform float uThreshold;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  vec3 softThreshold(vec3 c, float thresh) {
    float br = max(c.r, max(c.g, c.b));
    float knee = thresh * 0.65 + 1e-4;
    float soft = clamp(br - thresh + knee, 0.0, 2.0 * knee);
    soft = (soft * soft) / (4.0 * knee + 1e-5);
    float contrib = max(soft, br - thresh) / max(br, 1e-5);
    return c * max(contrib, 0.0);
  }

  vec3 karisWeighted(vec3 c) {
    return c / (1.0 + luma(c));
  }

  void main() {
    vec2 t = uTexelSize;
    vec3 a = texture(uSrcTex, vUv + vec2(-2.0,  2.0) * t).rgb;
    vec3 b = texture(uSrcTex, vUv + vec2( 0.0,  2.0) * t).rgb;
    vec3 c = texture(uSrcTex, vUv + vec2( 2.0,  2.0) * t).rgb;

    vec3 d = texture(uSrcTex, vUv + vec2(-2.0,  0.0) * t).rgb;
    vec3 e = texture(uSrcTex, vUv).rgb;
    vec3 f = texture(uSrcTex, vUv + vec2( 2.0,  0.0) * t).rgb;

    vec3 g = texture(uSrcTex, vUv + vec2(-2.0, -2.0) * t).rgb;
    vec3 h = texture(uSrcTex, vUv + vec2( 0.0, -2.0) * t).rgb;
    vec3 i = texture(uSrcTex, vUv + vec2( 2.0, -2.0) * t).rgb;

    vec3 j = texture(uSrcTex, vUv + vec2(-1.0,  1.0) * t).rgb;
    vec3 k = texture(uSrcTex, vUv + vec2( 1.0,  1.0) * t).rgb;
    vec3 l = texture(uSrcTex, vUv + vec2(-1.0, -1.0) * t).rgb;
    vec3 m = texture(uSrcTex, vUv + vec2( 1.0, -1.0) * t).rgb;

    vec3 result;
    if (uIsFirstPass == 1) {
      vec3 g0 = softThreshold((a + b + d + e) * 0.25, uThreshold);
      vec3 g1 = softThreshold((b + c + e + f) * 0.25, uThreshold);
      vec3 g2 = softThreshold((d + e + g + h) * 0.25, uThreshold);
      vec3 g3 = softThreshold((e + f + h + i) * 0.25, uThreshold);
      vec3 g4 = softThreshold((j + k + l + m) * 0.25, uThreshold);

      float w0 = 0.125 / (1.0 + luma(g0));
      float w1 = 0.125 / (1.0 + luma(g1));
      float w2 = 0.125 / (1.0 + luma(g2));
      float w3 = 0.125 / (1.0 + luma(g3));
      float w4 = 0.500 / (1.0 + luma(g4));
      result = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / max(w0 + w1 + w2 + w3 + w4, 1e-5);
    } else {
      result = e * 0.125;
      result += (a + c + g + i) * 0.03125;
      result += (b + d + f + h) * 0.0625;
      result += (j + k + l + m) * 0.125;
    }

    fragColor = vec4(max(result, vec3(0.0)), 1.0);
  }
  `;

  // =========================================================================
  // 5. HDR Bloom 9-Tap Tent Filter Upsample
  // =========================================================================
  const BLOOM_UPSAMPLE_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 fragColor;

  uniform sampler2D uSrcTex;
  uniform vec2 uTexelSize;
  uniform float uFilterRadius;

  void main() {
    vec2 r = uTexelSize * uFilterRadius;

    vec3 a = texture(uSrcTex, vUv + vec2(-r.x,  r.y)).rgb;
    vec3 b = texture(uSrcTex, vUv + vec2( 0.0,  r.y)).rgb;
    vec3 c = texture(uSrcTex, vUv + vec2( r.x,  r.y)).rgb;

    vec3 d = texture(uSrcTex, vUv + vec2(-r.x,  0.0)).rgb;
    vec3 e = texture(uSrcTex, vUv).rgb;
    vec3 f = texture(uSrcTex, vUv + vec2( r.x,  0.0)).rgb;

    vec3 g = texture(uSrcTex, vUv + vec2(-r.x, -r.y)).rgb;
    vec3 h = texture(uSrcTex, vUv + vec2( 0.0, -r.y)).rgb;
    vec3 i = texture(uSrcTex, vUv + vec2( r.x, -r.y)).rgb;

    vec3 col = e * 4.0 + (b + d + f + h) * 2.0 + (a + c + g + i);
    fragColor = vec4(col * (1.0 / 16.0), 1.0);
  }
  `;

  // =========================================================================
  // 6. Anamorphic Horizontal Lens Streak Blur (Interstellar IMAX Halation)
  // =========================================================================
  const ANAMORPHIC_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 fragColor;

  uniform sampler2D uSrcTex;
  uniform vec2 uStep;

  void main() {
    // 13-tap wide Gaussian horizontal streak
    vec3 sum = texture(uSrcTex, vUv).rgb * 0.148;
    float weights[6] = float[6](0.135, 0.112, 0.084, 0.056, 0.032, 0.015);
    float offsets[6] = float[6](1.4, 3.3, 5.5, 8.2, 11.4, 15.2);

    for (int i = 0; i < 6; i++) {
      vec2 off = uStep * offsets[i];
      sum += (texture(uSrcTex, vUv + off).rgb + texture(uSrcTex, vUv - off).rgb) * weights[i];
    }
    fragColor = vec4(sum, 1.0);
  }
  `;

  // =========================================================================
  // 7. Final Composite: Bloom + Anamorphic + ACES Filmic Tone Mapping + sRGB
  // =========================================================================
  const COMPOSITE_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 fragColor;

  uniform sampler2D uSceneTex;
  uniform sampler2D uBloomTex;
  uniform sampler2D uAnamorphicTex;

  uniform float uBloomIntensity;
  uniform float uAnamorphicIntensity;
  uniform float uExposure;

  // Stephen Hill / Krzysztof Narkowicz fitted ACES Filmic tone mapping
  // Preserves warm Interstellar amber hues & rolls bright inner plasma smoothly into creamy white!
  vec3 acesFitted(vec3 x) {
    const mat3 m1 = mat3(
      0.59719, 0.07600, 0.02840,
      0.35458, 0.90834, 0.13383,
      0.04823, 0.01566, 0.83777
    );
    const mat3 m2 = mat3(
      1.60475, -0.10208, -0.00327,
     -0.53108,  1.10813, -0.07276,
     -0.07367, -0.00605,  1.07602
    );
    vec3 v = m1 * x;
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return clamp(m2 * (a / b), 0.0, 1.0);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    // Very subtle optical radial chromatic dispersion near screen corners
    vec2 centered = vUv - 0.5;
    float r2 = dot(centered, centered);
    vec2 caOffset = centered * (0.0018 * r2);

    vec3 scene;
    scene.r = texture(uSceneTex, vUv + caOffset).r;
    scene.g = texture(uSceneTex, vUv).g;
    scene.b = texture(uSceneTex, vUv - caOffset).b;

    vec3 bloom = texture(uBloomTex, vUv).rgb;
    vec3 anamorphic = texture(uAnamorphicTex, vUv).rgb;

    // Combine linear HDR light sources
    vec3 hdr = scene
      + bloom * uBloomIntensity * 0.72
      + anamorphic * vec3(1.06, 0.96, 0.92) * uAnamorphicIntensity * 0.48;

    hdr *= uExposure;

    // Filmic tone mapping
    vec3 mapped = acesFitted(hdr);

    // Subtle cinema lens vignette
    float vig = 1.0 - r2 * 0.42;
    mapped *= clamp(vig, 0.68, 1.0);

    // Exact sRGB encoding
    vec3 srgb = mix(
      12.92 * mapped,
      1.055 * pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
      step(vec3(0.0031308), mapped)
    );

    // Triangular-PDF 8-bit dithering eliminates banding in dark space
    float dither = (hash12(gl_FragCoord.xy) + hash12(gl_FragCoord.xy + 17.3) - 1.0) / 255.0;
    srgb = clamp(srgb + dither, 0.0, 1.0);

    fragColor = vec4(srgb, 1.0);
  }
  `;

  Gargantua.Shaders = {
    FULLSCREEN_VS,
    NOISE_BAKE_FS,
    SKYBOX_BAKE_FS,
    BLACKHOLE_FS,
    BLOOM_DOWNSAMPLE_FS,
    BLOOM_UPSAMPLE_FS,
    ANAMORPHIC_FS,
    COMPOSITE_FS,
  };
})(window);
