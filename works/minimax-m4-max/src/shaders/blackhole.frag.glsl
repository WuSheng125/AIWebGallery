// Gargantua-style black hole: Kerr ray tracing in Boyer–Lindquist coordinates.
//
// The photon is traced BACKWARD from a static observer (the camera) through the
// Kerr spacetime with M = 1. The equations of motion are integrated in the
// affine parameter with RK4 (see tools/kerr-reference.mjs for the derivation and
// the numerical validation of this kernel):
//
//   Σ = r² + a²μ²,  Δ = r² − 2r + a²,  K1 = (L − a)² + Q,  K2 = Q + L² − a²
//   R  = (r² + a² − aL)² − Δ·K1
//   r''  = [2r(r² + a² − aL) − (r − 1)K1]/Σ² − 2r·R/Σ³ − 2a²μ r' μ'/Σ
//   μ''  = [−μ(K2 + 2a²μ²)]/Σ² − 2μ'(r r' + a²μ μ')/Σ
//   φ'   = −[L/sin²θ + a(2r − aL)/Δ]/Σ
//
// (μ = cos θ; L and Q are the photon's conserved angular momentum and Carter
// constant, E = 1.) Two choices keep the integration well conditioned in single
// precision: the state carries q = sin²θ near the spin axis (|μ| ≥ 1/√2), where
// 1 − μ² would lose all significant digits, and q = μ near the equator; and the
// azimuth is carried as the unit vector (cos φ, sin φ) instead of φ itself,
// which swings by π within a tiny region close to the axis.
//
// Far from the hole (r > rFar) the ray is a straight line plus the first-order
// weak-field deflection, which removes most of the integration steps.

precision highp float;
precision highp int;
precision highp sampler3D;

uniform vec2 uResolution;
uniform float uTanHalfFov;
uniform vec3 uCam;          // r0 (in M), theta0 (polar angle), roll
uniform float uCamPhi;      // camera azimuth around the spin axis
uniform float uA;           // spin used by the dynamics (0 when lensing is off)
uniform float uSpin;        // physical spin a/M (disk physics, horizon)
uniform float uMass;        // 1 = lensing on, 0 = flat-space light propagation
uniform float uHorizon;     // event horizon radius (slightly enlarged)
uniform float uDiskOn;
uniform float uDiskIn;      // inner radius (M)
uniform float uDiskOut;     // outer radius (M)
uniform float uDiskThick;   // half-thickness / radius
uniform float uDiskTemp;    // peak temperature (K)
uniform float uDiskBright;
uniform float uDiskOpacity;
uniform float uDoppler;     // 0 = none (movie look), 1 = physical
uniform float uTurb;        // turbulence contrast
uniform float uFlow;        // disk pattern time (in M)
uniform float uStarBright;
uniform float uStarDensity;
uniform float uGalaxy;
uniform float uEloc;        // camera energy factor (static observer)
uniform int uMaxSteps;
uniform float uStepScale;
uniform int uSamples;
uniform float uExposure;
uniform sampler3D uNoise;

out vec4 fragColor;

const float PI = 3.14159265358979;
const float FLOW_T = 50.0;   // flow-map cycle (in M)
const float MU_SWITCH = 0.5;       // |μ| where the θ state switches between sin²θ and μ
const float U_SWITCH = 0.75;       // the same point in terms of sin²θ = 1 − μ²

// per-ray constants (set in tracePixel)
float gA, gA2, gL, gK1, gK2, gSMin2, gMuMax, gSgn, gPoleFade;

// ---------------------------------------------------------------------------
// hashing / noise
// ---------------------------------------------------------------------------
uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
vec4 hash4(ivec3 p) {
  uint h = pcg(uint(p.x) + pcg(uint(p.y) + pcg(uint(p.z))));
  uint h2 = pcg(h), h3 = pcg(h2), h4 = pcg(h3);
  return vec4(float(h), float(h2), float(h3), float(h4)) * (1.0 / 4294967296.0);
}

// smooth value noise from a 64³ tileable texture (quintic interpolation)
float n3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return textureLod(uNoise, (i + f + 0.5) * (1.0 / 64.0), 0.0).r;
}

// ---------------------------------------------------------------------------
// blackbody colour (Planckian locus, Krystek 1985), linear sRGB, luminance 1
// ---------------------------------------------------------------------------
vec3 blackbody(float T) {
  float t = clamp(T, 1000.0, 25000.0) * 0.001;
  float x;
  if (t < 4.0) x = -0.2661239 / (t * t * t) - 0.2343589 / (t * t) + 0.8776956 / t + 0.179910;
  else x = -3.0258469 / (t * t * t) + 2.1070379 / (t * t) + 0.2226347 / t + 0.240390;
  float y;
  if (t < 2.222) y = -1.1063814 * x * x * x - 1.34811020 * x * x + 2.18555832 * x - 0.20219683;
  else if (t < 4.0) y = -0.9549476 * x * x * x - 1.37418593 * x * x + 2.09137015 * x - 0.16748867;
  else y = 3.0817580 * x * x * x - 5.87338670 * x * x + 3.75112997 * x - 0.37001483;
  float X = x / y, Z = (1.0 - x - y) / y;
  vec3 rgb = vec3(
    3.2406 * X - 1.5372 - 0.4986 * Z,
    -0.9689 * X + 1.8758 + 0.0415 * Z,
    0.0557 * X - 0.2040 + 1.0570 * Z);
  return max(rgb, vec3(0.0));
}

// ---------------------------------------------------------------------------
// geodesic kernel
// State: (r, q, (cosφ, sinφ), r', μ') with q = sin²θ (mode 0, |μ| ≥ 1/√2) or
// q = μ (mode 1). Returns (r'', μ'', q') and the derivative of (cosφ, sinφ).
// ---------------------------------------------------------------------------
vec3 deriv(float r, float q, vec2 cs, float rp, float mup, float mode, out vec2 dcs, out float js) {
  float mu, s2;
  if (mode < 0.5) { s2 = max(q, 0.0); mu = gSgn * sqrt(max(1.0 - q, 0.0)); }
  else { mu = q; s2 = max(1.0 - q * q, 0.0); }
  float Sig = r * r + gA2 * mu * mu;
  float iS = 1.0 / Sig, iS2 = iS * iS, iS3 = iS2 * iS;
  float P = r * r + gA2 - gA * gL;
  float Del = r * r - 2.0 * uMass * r + gA2;
  float R = P * P - Del * gK1;
  float phip = -(gL / max(s2, gSMin2) + gA * (2.0 * r - gA * gL) / Del) * iS;
  dcs = vec2(-phip * cs.y, phip * cs.x);
  // the part of φ' that is singular at the spin axis (integrated separately so
  // that it can be replaced by its analytic value for rays passing close to it)
  js = mode < 0.5 ? -gL / max(s2, gSMin2) * iS : 0.0;
  return vec3(
    (2.0 * r * P - (r - uMass) * gK1) * iS2 - 2.0 * r * R * iS3 - 2.0 * gA2 * mu * rp * mup * iS,
    -mu * (gK2 + 2.0 * gA2 * mu * mu) * iS2 - 2.0 * mup * (r * rp + gA2 * mu * mup) * iS,
    mode < 0.5 ? -2.0 * mu * mup : mup);
}

vec3 bend(vec3 d, vec3 er, float delta) {
  vec3 toward = -er + dot(er, d) * d;
  float l2 = dot(toward, toward);
  if (l2 < 1e-12) return d;
  toward *= inversesqrt(l2);
  return d * cos(delta) + toward * sin(delta);
}

// ---------------------------------------------------------------------------
// accretion disk
// ---------------------------------------------------------------------------
float diskSigma(float r) {
  float wIn = 0.12 * uDiskIn + 0.25;
  float inner = smoothstep(uDiskIn, uDiskIn + wIn, r);
  float outer = 1.0 - smoothstep(uDiskOut * 0.55, uDiskOut, r);
  return inner * outer * outer;
}

// turbulence factor (≈1 on average) from two flow-advected noise layers
float diskPattern(float r, float phi, float mu, out float ring) {
  float lr = log(r);
  float om = 1.0 / (pow(r, 1.5) + uSpin);
  float tau = uFlow / FLOW_T;
  float p1 = fract(tau), p2 = fract(tau + 0.5);
  float w1 = 1.0 - abs(2.0 * p1 - 1.0), w2 = 1.0 - w1;
  float a1 = phi + uCamPhi - om * FLOW_T * p1;
  float a2 = phi + uCamPhi - om * FLOW_T * p2 + 2.1;
  float z = mu / uDiskThick;
  vec3 off = vec3(0.0, 0.6, -0.4) * z;
  vec3 q1 = vec3(lr * 9.0, 2.6 * cos(a1), 2.6 * sin(a1)) + off;
  vec3 q2 = vec3(lr * 9.0 + 7.3, 2.6 * cos(a2), 2.6 * sin(a2)) + off;
  float n1 = 0.62 * n3(q1) + 0.38 * n3(q1 * 2.7 + 3.1) - 0.5;
  float n2 = 0.62 * n3(q2) + 0.38 * n3(q2 * 2.7 + 3.1) - 0.5;
  float n = 0.5 + (w1 * n1 + w2 * n2) * inversesqrt(w1 * w1 + w2 * w2);
  ring = n3(vec3(lr * 34.0 + 0.5, 3.3, 7.7));
  return clamp(1.0 + uTurb * (n - 0.5) * 4.2, 0.2, 2.4);
}

// ---------------------------------------------------------------------------
// sky: stars on a tangent-warped cube map + a faint Milky Way band
// ---------------------------------------------------------------------------
vec3 faceDir(float face, vec2 uv) {
  if (face < 0.5) return normalize(vec3(1.0, uv.x, uv.y));
  if (face < 1.5) return normalize(vec3(-1.0, uv.x, uv.y));
  if (face < 2.5) return normalize(vec3(uv.y, 1.0, uv.x));
  if (face < 3.5) return normalize(vec3(uv.y, -1.0, uv.x));
  if (face < 4.5) return normalize(vec3(uv.x, uv.y, 1.0));
  return normalize(vec3(uv.x, uv.y, -1.0));
}

vec3 starLayer(vec3 d, float N, float prob, float fp, float gain) {
  vec3 a = abs(d);
  vec2 uv;
  float face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (a.y >= a.z) { uv = d.zx / a.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  uv = atan(uv) * (4.0 / PI);
  vec2 g = (uv * 0.5 + 0.5) * N;
  vec2 cell = floor(g);
  vec4 rnd = hash4(ivec3(int(cell.x), int(cell.y), int(face)));
  if (rnd.z > prob) return vec3(0.0);
  vec4 rnd2 = hash4(ivec3(int(cell.x) + 977, int(cell.y) + 313, int(face) + 5));
  vec2 sp = 0.25 + 0.5 * rnd.xy;
  vec2 suv = tan((cell + sp) / N * 2.0 - 1.0) * (PI / 4.0);
  vec3 sd = faceDir(face, suv);
  float dist = length(d - sd);
  float size = max(0.0011, 0.75 * fp);
  float flux = min(pow(max(rnd.w, 0.02), -0.85), 28.0) * 0.11;
  float I = flux * exp(-dist * dist / (2.0 * size * size)) * (0.0011 * 0.0011) / (size * size);
  return blackbody(mix(3000.0, 14000.0, rnd2.x * rnd2.x)) * I * gain;
}

vec3 sky(vec3 d, float fp) {
  vec3 gn = normalize(vec3(0.32, 0.22, 0.92));
  float lat = dot(d, gn);
  float band = exp(-lat * lat * 14.0);
  float n = 0.55 * n3(d * 3.1 + 5.0) + 0.3 * n3(d * 7.3 + 9.0) + 0.15 * n3(d * 17.0 + 2.0);
  float dust = smoothstep(0.42, 0.62, 0.6 * n3(d * 5.3 + 21.0) + 0.4 * n3(d * 12.7 + 4.0));
  float dens = uStarDensity * (1.0 + 1.6 * band * uGalaxy);
  vec3 col = starLayer(d, 44.0, min(0.5 * dens, 0.95), fp, 1.0);
  col += starLayer(d, 104.0, min(0.42 * dens, 0.95), fp, 0.55);
  col *= gPoleFade;
  vec3 mw = mix(vec3(1.0, 0.78, 0.55), vec3(0.62, 0.74, 1.0), smoothstep(0.0, 0.5, abs(lat)));
  col += mw * band * (0.25 + 1.5 * n) * (1.0 - 0.75 * dust) * 0.055 * uGalaxy;
  return col * uStarBright;
}

// ---------------------------------------------------------------------------
// one camera ray
// ---------------------------------------------------------------------------
vec3 tracePixel(vec2 ndc) {
  ndc.x *= uResolution.x / uResolution.y;
  vec2 p = ndc * uTanHalfFov;
  float cr = cos(uCam.z), sr = sin(uCam.z);
  p = vec2(cr * p.x - sr * p.y, sr * p.x + cr * p.y);
  // local direction (n_r, n_θ, n_φ): forward = −e_r, up = −e_θ, right = e_φ
  vec3 n = normalize(vec3(-1.0, -p.y, p.x));

  float r0 = uCam.x, mu0 = cos(uCam.y), s0 = sin(uCam.y);
  float a = uA;
  gA = a; gA2 = a * a;
  float Sig0 = r0 * r0 + gA2 * mu0 * mu0;
  float Del0 = r0 * r0 - 2.0 * uMass * r0 + gA2;
  float lapse2 = Sig0 - 2.0 * uMass * r0;
  // conserved quantities of the photon (its momentum points along −n)
  gL = s0 * (-n.z * Sig0 * sqrt(Del0) - 2.0 * a * r0 * s0) / lapse2;
  float Q = n.y * n.y * Sig0 * Sig0 / lapse2 + mu0 * mu0 * gL * gL / (s0 * s0) - gA2 * mu0 * mu0;
  gK1 = (gL - a) * (gL - a) + Q;
  gK2 = Q + gL * gL - gA2;
  // smallest sin²θ reached by the ray (turning point in θ), stable for a → 0
  float W = gK2 + 2.0 * gA2;
  gSMin2 = 2.0 * gL * gL / (W + sqrt(max(W * W - 4.0 * gA2 * gL * gL, 0.0)));
  gMuMax = sqrt(max(1.0 - gSMin2, 0.0));
  gSgn = mu0 >= 0.0 ? 1.0 : -1.0;

  float bEff = sqrt(max(gK2, 1e-12));
  float rFar = max(max(4.0 * bEff, uDiskOut + 1.0), 20.0);
  // Rays that pass close to the spin axis (sin²θ_min ≪ 1) are extremely
  // sensitive to the accuracy of the θ motion: up to ten times smaller steps.
  float stepK = uStepScale * clamp(gSMin2 / 0.02, 0.1, 1.0);
  float sqrtSMin = sqrt(gSMin2);
  // ... and the sky lookup is unreliable when they pass within ~0.1° of it
  gPoleFade = uMass > 0.5 ? smoothstep(2e-7, 3e-6, gSMin2) : 1.0;
  // weight of the analytic correction of the azimuth swing (rays with sinθ_min < 0.03)
  float poleFix = uMass > 0.5 ? 1.0 - smoothstep(0.004, 0.02, gSMin2) : 0.0;

  float r = r0, q, mode, rp, mup;
  vec2 cs = vec2(1.0, 0.0);
  mode = abs(mu0) >= MU_SWITCH ? 0.0 : 1.0;
  q = mode < 0.5 ? s0 * s0 : mu0;
  rp = n.x * sqrt(Del0 / lapse2);
  mup = -s0 * n.y / sqrt(lapse2);
  bool escaped = false;
  vec3 skyDir = vec3(0.0);
  vec3 col = vec3(0.0);
  float trans = 1.0;

  if (r0 > rFar) {
    // far field: straight line from the camera to the sphere r = rFar
    vec3 er = vec3(s0, 0.0, mu0), et = vec3(mu0, 0.0, -s0), ep = vec3(0.0, 1.0, 0.0);
    float phip = -(gL / (s0 * s0) + a * (2.0 * r0 - a * gL) / Del0) / Sig0;
    vec3 d = normalize(rp * er + (-r0 * mup / s0) * et + (r0 * s0 * phip) * ep);
    float cosPsi = -dot(d, er);
    if (uMass > 0.0) d = bend(d, er, (uMass / bEff) * (2.0 - 3.0 * cosPsi + cosPsi * cosPsi * cosPsi));
    if (cosPsi <= 0.0) {
      escaped = true;
      skyDir = d;
    } else {
      vec3 pos = r0 * er;
      float bq = dot(pos, d);
      float t = -bq - sqrt(max(bq * bq - (r0 * r0 - rFar * rFar), 0.0));
      vec3 p1 = pos + t * d;
      float phi1 = atan(p1.y, p1.x);
      float mu1 = clamp(p1.z / rFar, -1.0, 1.0);
      float Th = Q - mu1 * mu1 * gK2 - gA2 * mu1 * mu1 * mu1 * mu1;
      if (Th < 0.0) { mu1 = sign(mu1) * gMuMax; Th = 0.0; }
      float s1 = sqrt(max(1.0 - mu1 * mu1, 0.0));
      float Sig = rFar * rFar + gA2 * mu1 * mu1;
      float P = rFar * rFar + gA2 - a * gL;
      float R = P * P - (rFar * rFar - 2.0 * uMass * rFar + gA2) * gK1;
      float nt = dot(d, vec3(mu1 * cos(phi1), mu1 * sin(phi1), -s1));
      r = rFar;
      cs = vec2(cos(phi1), sin(phi1));
      gSgn = mu1 >= 0.0 ? 1.0 : -1.0;
      mode = abs(mu1) >= MU_SWITCH ? 0.0 : 1.0;
      q = mode < 0.5 ? s1 * s1 : mu1;
      rp = -sqrt(max(R, 0.0)) / Sig;
      mup = -sign(nt) * sqrt(Th) / Sig;
    }
  }

  float qc = 0.0;           // Kahan compensation: the θ state is q − qc
  float J = 0.0;            // ∫ of the singular part of φ' since entering sin²θ mode
  float hT = uDiskThick;
  bool diskOn = uDiskOn > 0.5;

  for (int i = 0; i < uMaxSteps && !escaped; i++) {
    vec2 dcs0; float js0;
    vec3 d0 = deriv(r, q, cs, rp, mup, mode, dcs0, js0);
    float h = stepK * r * clamp(r / bEff, 1.0, 2.0);
    h = min(h, 0.5 / max(length(dcs0), 1e-9));
    bool nearDisk = diskOn && r > uDiskIn * 0.97 && r < uDiskOut * 1.03;
    float absMu = abs(q);   // only meaningful in μ-mode (the disk is near the equator)
    if (mode < 0.5) {
      // close to the turning point in θ the azimuth rate has a narrow peak: keep
      // the step a fraction of the distance to the turning point
      float Sig = r * r + gA2 * (1.0 - q);
      h = min(h, (Sig / bEff) * (0.3 * sqrt(max(q - gSMin2, 0.0)) + 0.125 * sqrtSMin));
      if (d0.z > 0.0) h = min(h, (U_SWITCH - q) / d0.z * 1.00001);
    } else {
      if (q * mup > 0.0) h = min(h, (MU_SWITCH - absMu) / abs(mup) * 1.00001);
      if (nearDisk) {
        // land on the surfaces |μ| = hT so that steps are fully inside or outside
        if (absMu <= hT) {
          if (q * mup > 0.0) h = min(h, (hT - absMu) / abs(mup) * 1.02 + 1e-7);
        } else if (q * mup < 0.0) {
          h = min(h, (absMu - hT) / abs(mup) * 1.02 + 1e-7);
        }
      }
    }

    // RK4 on (r, q, cosφ, sinφ, r', μ')
    float r2 = r + 0.5 * h * rp, q2 = q + 0.5 * h * d0.z;
    vec2 cs2 = cs + 0.5 * h * dcs0;
    float rp2 = rp + 0.5 * h * d0.x, mup2 = mup + 0.5 * h * d0.y;
    vec2 dcs1; float js1;
    vec3 d1 = deriv(r2, q2, cs2, rp2, mup2, mode, dcs1, js1);
    float r3 = r + 0.5 * h * rp2, q3 = q + 0.5 * h * d1.z;
    vec2 cs3 = cs + 0.5 * h * dcs1;
    float rp3 = rp + 0.5 * h * d1.x, mup3 = mup + 0.5 * h * d1.y;
    vec2 dcs2; float js2;
    vec3 d2 = deriv(r3, q3, cs3, rp3, mup3, mode, dcs2, js2);
    float r4 = r + h * rp3, q4 = q + h * d2.z;
    vec2 cs4 = cs + h * dcs2;
    float rp4 = rp + h * d2.x, mup4 = mup + h * d2.y;
    vec2 dcs3; float js3;
    vec3 d3 = deriv(r4, q4, cs4, rp4, mup4, mode, dcs3, js3);
    float w = h / 6.0;
    float rNew = r + w * (rp + 2.0 * rp2 + 2.0 * rp3 + rp4);
    // Kahan summation for the θ state: rays that pass close to the spin axis are
    // sensitive to errors far below single precision
    float yq = w * (d0.z + 2.0 * d1.z + 2.0 * d2.z + d3.z) - qc;
    float qNew = q + yq;
    qc = (qNew - q) - yq;
    vec2 csNew = cs + w * (dcs0 + 2.0 * dcs1 + 2.0 * dcs2 + dcs3);
    rp += w * (d0.x + 2.0 * d1.x + 2.0 * d2.x + d3.x);
    J += w * (js0 + 2.0 * js1 + 2.0 * js2 + js3);
    mup += w * (d0.y + 2.0 * d1.y + 2.0 * d2.y + d3.y);

    // volume rendering of the disk slab (vertical profile (1 − x²)², x = μ/hT)
    if (diskOn && mode > 0.5 && trans > 0.004 && absMu <= hT) {
      float xa = clamp(q / hT, -1.0, 1.0);
      float xb = clamp(qNew / hT, -1.0, 1.0);
      float dx = xb - xa;
      int nSub = int(clamp(ceil(abs(dx) / 0.5), 1.0, 4.0));
      float hSub = h / float(nSub);
      for (int j = 0; j < nSub; j++) {
        float x0 = xa + dx * float(j) / float(nSub);
        float x1 = xa + dx * float(j + 1) / float(nSub);
        float x0sq = x0 * x0, x1sq = x1 * x1;
        float D = 1.0 - 0.66666667 * (x0sq + x0 * x1 + x1sq)
          + 0.2 * (x0sq * x0sq + x0sq * x0 * x1 + x0sq * x1sq + x0 * x1sq * x1 + x1sq * x1sq);
        float N3 = (1.0 - x0sq) * (1.0 - x0sq) + (1.0 - x0sq) * (1.0 - x1sq) + (1.0 - x1sq) * (1.0 - x1sq);
        float xc = D > 1e-5 ? (x0 + x1) * N3 / (6.0 * D) : 0.5 * (x0 + x1);
        float tc = abs(dx) > 1e-6 ? (xc - xa) / dx : 0.5;
        float rc = r + tc * (rNew - r);
        float sig = diskSigma(rc);
        if (sig > 0.0) {
          vec2 csc = cs + tc * (csNew - cs);
          float phc = atan(csc.y, csc.x);
          float muc = xc * hT;
          float ring;
          float turb = diskPattern(rc, phc, muc, ring);
          turb = mix(1.0, turb * (1.0 + uTurb * (ring - 0.5) * 1.6), gPoleFade);
          // column density of this sub-segment: Σ·turb·∫g ds, g = (1 − x²)²
          float column = sig * turb * (0.9375 * D * hSub) / (rc * hT);
          float alpha = 1.0 - exp(-uDiskOpacity * column);
          // temperature profile and redshift factor g = E_obs / E_emit
          float temp = uDiskTemp * mix(1.0, 0.78, smoothstep(1.3 * uDiskIn, uDiskOut, rc))
            * (1.0 - exp(-(rc - uDiskIn) * 3.0 / uDiskIn)) * (1.0 + 0.22 * uTurb * (turb - 1.0));
          float rs15 = pow(rc, -1.5);
          float om = 1.0 / (rc * sqrt(rc) + uSpin);
          float ut = (1.0 + uSpin * rs15) / sqrt(max(1.0 - 3.0 / rc + 2.0 * uSpin * rs15, 0.04));
          float g = mix(1.0, uEloc / (ut * (1.0 - om * gL)), uDoppler);
          float Tobs = g * temp;
          float t4 = Tobs / uDiskTemp;
          t4 *= t4; t4 *= t4;
          col += trans * alpha * blackbody(Tobs) * (uDiskBright * t4);
          trans *= 1.0 - alpha;
        }
      }
    }

    // the ray cannot go past its turning point in θ; switch q ↔ μ at |μ| = 1/√2
    if (mode < 0.5) {
      if (qNew < gSMin2) {
        qNew = gSMin2; qc = 0.0;
        if (gSgn * mup > 0.0) mup = -mup;
      }
      if (qNew >= U_SWITCH) {
        // The swing of φ across the pole is very sensitive to rounding errors in
        // single precision. For rays that pass close to the axis it is replaced
        // by its analytic value (exactly π for Schwarzschild, to first order in
        // a²/b² otherwise): from |μ| = 1/2 to the turning point and back,
        // ∫ −L/(sin²θ·Σ) dλ = 2 asin(μL/(sinθ·√(Q+a²))) − sgn(L)·π.
        float arg = clamp(0.57735027 * gL / sqrt(Q + gA2), -1.0, 1.0);
        float delta = (2.0 * asin(arg) - sign(gL) * PI - J) * poleFix;
        float cd = cos(delta), sd = sin(delta);
        csNew = vec2(cd * csNew.x - sd * csNew.y, sd * csNew.x + cd * csNew.y);
        J = 0.0;
        qNew = gSgn * sqrt(max(1.0 - qNew, 0.0)); qc = 0.0;
        mode = 1.0;
      }
    } else {
      if (abs(qNew) > gMuMax) {
        qNew = sign(qNew) * gMuMax; qc = 0.0;
        if (qNew * mup > 0.0) mup = -mup;
      }
      if (abs(qNew) >= MU_SWITCH) {
        // sin²θ = 1 − μ² with μ = q − qc, landing on |μ| = 1/2 so that the main
        // part (3/4) is exact and the rest goes into the compensation
        float lo = (qNew - MU_SWITCH) * (qNew + MU_SWITCH) - 2.0 * qNew * qc;
        gSgn = qNew >= 0.0 ? 1.0 : -1.0;
        qNew = 1.0 - MU_SWITCH * MU_SWITCH;
        qc = lo;
        mode = 0.0;
      }
    }
    r = rNew; q = qNew; cs = normalize(csNew);
    if (r < uHorizon) break;                       // captured: black
    if (r > rFar && rp > 0.0) { escaped = true; break; }
    if (trans < 0.004) break;
  }

  if (escaped) {
    float mu, s2;
    if (mode < 0.5) { s2 = max(q, 0.0); mu = gSgn * sqrt(max(1.0 - q, 0.0)); }
    else { mu = q; s2 = max(1.0 - q * q, 0.0); }
    float s = sqrt(s2);
    vec3 er = vec3(s * cs.x, s * cs.y, mu);
    vec3 et = vec3(mu * cs.x, mu * cs.y, -s);
    vec3 ep = vec3(-cs.y, cs.x, 0.0);
    float Del = r * r - 2.0 * uMass * r + gA2;
    float phip = -(gL / max(s2, gSMin2) + gA * (2.0 * r - gA * gL) / Del) / (r * r + gA2 * mu * mu);
    vec3 d = normalize(rp * er + (-r * mup / s) * et + (r * s * phip) * ep);
    float cosPsi = dot(d, er);
    if (uMass > 0.0) d = bend(d, er, (uMass / bEff) * (2.0 - 3.0 * cosPsi + cosPsi * cosPsi * cosPsi));
    skyDir = d;
  }

  if (trans > 0.004 && escaped) {
    float fp = length(fwidth(skyDir));
    // the camera sits at azimuth uCamPhi; the sky is fixed in the global frame
    float c = cos(uCamPhi), s = sin(uCamPhi);
    col += trans * sky(vec3(c * skyDir.x - s * skyDir.y, s * skyDir.x + c * skyDir.y, skyDir.z), fp);
  }
  return col;
}

vec2 sampleOffset(int i, int n) {
  if (n <= 1) return vec2(0.0);
  if (n == 2) return i == 0 ? vec2(-0.25, 0.25) : vec2(0.25, -0.25);
  if (i == 0) return vec2(-0.125, -0.375);
  if (i == 1) return vec2(0.375, -0.125);
  if (i == 2) return vec2(-0.375, 0.125);
  return vec2(0.125, 0.375);
}

void main() {
  vec3 acc = vec3(0.0);
  int n = max(uSamples, 1);
  for (int s = 0; s < n; s++) {
    vec2 ndc = ((gl_FragCoord.xy + sampleOffset(s, n)) / uResolution) * 2.0 - 1.0;
    acc += tracePixel(ndc);
  }
  vec3 c = acc / float(n);
#ifdef LDR_OUT
  // fallback for devices without float render targets: no bloom, tone-map here
  c *= uExposure;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  c = pow(c, vec3(1.0 / 2.2));
#endif
  fragColor = vec4(c, 1.0);
}
