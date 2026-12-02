// 黑洞着色器：对每个像素做史瓦西时空中的光线测地线数值积分。
// 单位：史瓦西半径 Rs = 1（uRs 可调）。零测地线满足 a = -1.5 * Rs * h² * pos / r⁵（h 为守恒角动量），
// 这是 Binet 方程 u'' + u = 1.5 Rs u² 的三维等价形式，光子球 (1.5 Rs)、阴影 (≈2.6 Rs)、
// 引力透镜弧与光子环都由积分自然涌现，而非手工绘制。

export const blackHoleVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const blackHoleFrag = /* glsl */ `
precision highp float;

#define PI 3.141592653589793
#define MAX_STEPS 640

varying vec2 vUv;

uniform vec3  uCamPos;
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform vec3  uCamFwd;
uniform float uTanHalfFov;
uniform float uAspect;
uniform vec2  uPixelSize;      // 一个像素对应的 NDC 尺寸 (2/w, 2/h)
uniform float uTime;

uniform float uRs;             // 史瓦西半径
uniform float uInner;          // 吸积盘内半径
uniform float uOuter;          // 吸积盘外半径
uniform float uTemp;           // 吸积盘内缘温度 (K)
uniform float uBrightness;
uniform float uOpacity;
uniform float uDoppler;        // 0..1 多普勒集束 + 引力红移强度
uniform float uSpinSpeed;      // 盘旋转速度倍率
uniform float uStarBrightness;
uniform int   uMaxSteps;
uniform float uStepScale;
uniform int   uSamples;        // 每像素采样数（1 或 2，用于抗锯齿）
uniform float uEscape;         // 逃逸判定半径
uniform float uTexel;          // 吸积盘纹理沿径向的纹素尺寸（世界单位）

uniform samplerCube uStars;
uniform sampler2D  uDiskTex;

// 普朗克轨迹近似：返回归一化（最大通道为 1）的黑体颜色
vec3 blackbody(float t) {
  t = clamp(t, 1000.0, 40000.0);
  float k = pow(t, -1.5);
  vec3 c;
  c.r = 56100000.0 * k + 148.0;
  c.g = (t > 6500.0) ? (35200000.0 * k + 184.0) : (100.04 * log(t) - 623.6);
  c.b = 194.18 * log(t) - 1448.6;
  return clamp(c, 0.0, 255.0) / 255.0;
}

// 吸积盘在穿越点 p 处的辐射。photonDir = 光子传播方向（指向相机）。
vec3 diskShade(vec3 p, vec3 photonDir, float dist, out float alpha) {
  float rd = length(p.xz);
  float x = uInner / rd;                               // 内缘处为 1，向外递减

  // 径向辐射率：电影中的盘比真实 Novikov–Thorne 剖面均匀得多，这里取折中的缓降剖面
  float prof = pow(x, 0.9) * (1.0 - 0.35 * sqrt(x)) * 1.54;
  float edge = smoothstep(uOuter, uOuter * 0.84, rd);    // 外缘柔和淡出
  prof *= edge;

  // 程序化条纹纹理 + 开普勒较差自转（双相位流动，避免无限剪切）
  float phi = atan(p.z, p.x);
  float u = phi / (2.0 * PI);
  float v = (rd - uInner) / (uOuter - uInner);
  float omega = uSpinSpeed * 0.35 * pow(3.0 * uRs / rd, 1.5);           // ω ∝ r^-1.5
  float omegaMid = uSpinSpeed * 0.35 * pow(3.0 * uRs / (0.5 * (uInner + uOuter)), 1.5);
  float dOm = (omega - omegaMid) / (2.0 * PI);
  float period = 7.0;
  float f0 = fract(uTime / period);
  float f1 = fract(uTime / period + 0.5);
  float w0 = 1.0 - abs(2.0 * f0 - 1.0);
  float base = u - omegaMid * uTime / (2.0 * PI);
  // 根据像素足迹手动选择 LOD（循环内为发散控制流，隐式导数不可靠）
  float footprint = dist * uTanHalfFov * uPixelSize.y;
  float lod = clamp(log2(max(footprint / uTexel, 1.0)) + 0.4, 0.0, 4.0);   // +0.4 偏置：掠射角下抑制摩尔纹
  vec2 t0 = textureLod(uDiskTex, vec2(base - dOm * (f0 - 0.5) * period, v), lod).rg;
  vec2 t1 = textureLod(uDiskTex, vec2(base - dOm * (f1 - 0.5) * period, v), lod).rg;
  vec2 tex = mix(t1, t0, w0);
  float density = (0.15 + 0.85 * tex.r) * (0.55 + 0.9 * tex.g);

  // 相对论多普勒集束与引力红移
  float beta = clamp(inversesqrt(2.0 * max(rd / uRs - 1.0, 0.5)), 0.0, 0.7);   // 圆轨道速度
  vec3 orbitalDir = normalize(vec3(-p.z, 0.0, p.x));
  float gamma = inversesqrt(1.0 - beta * beta);
  float doppler = 1.0 / (gamma * (1.0 - beta * dot(orbitalDir, photonDir)));
  float grav = sqrt(max(1.0 - uRs / rd, 0.0));
  float shift = mix(1.0, doppler * grav, uDoppler);

  float T = uTemp * pow(x, 0.5) * shift;
  vec3 col = blackbody(T);
  float I = uBrightness * 1.7 * prof * density * pow(shift, 3.0);

  // 不透明度随外缘淡出的平方衰减：避免"发光已消失但仍在遮挡星空"的暗环
  alpha = clamp(density * 1.5, 0.0, 1.0) * uOpacity * edge * edge;
  return col * I;
}

vec3 trace(vec3 ro, vec3 rd) {
  vec3 pos = ro;
  vec3 vel = rd;
  vec3 hv = cross(pos, vel);
  float h2 = dot(hv, hv);
  float r2 = dot(pos, pos);
  vec3 acc = -1.5 * uRs * h2 * pos / (r2 * r2 * sqrt(r2));

  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool escaped = false;

  for (int i = 0; i < MAX_STEPS; i++) {
    if (i >= uMaxSteps) break;
    float r = sqrt(r2);
    if (r < uRs) return col;                                   // 落入事件视界：黑
    if (r > uEscape && dot(pos, vel) > 0.0) { escaped = true; break; }

    // 自适应步长：远离黑洞处大步，光子球附近小步；速度 Verlet（二阶、辛）
    float dt = uStepScale * max(0.025, 0.1 * r);
    vec3 prev = pos;
    pos += vel * dt + 0.5 * acc * dt * dt;
    r2 = dot(pos, pos);
    vec3 acc2 = -1.5 * uRs * h2 * pos / (r2 * r2 * sqrt(r2));
    vel += 0.5 * (acc + acc2) * dt;
    acc = acc2;

    // 赤道面穿越检测：在两步之间线性插值出精确交点（薄盘无需细步长）
    if (prev.y * pos.y < 0.0) {
      float t = prev.y / (prev.y - pos.y);
      vec3 pc = mix(prev, pos, t);
      float rdc = length(pc.xz);
      if (rdc > uInner && rdc < uOuter) {
        float a;
        vec3 e = diskShade(pc, -normalize(vel), length(pc - ro), a);
        col += trans * e;
        trans *= 1.0 - a;
        if (trans < 0.005) return col;
      }
    }
  }

  // 逃逸：按最终（已被弯曲的）方向采样星空 → 星光被引力透镜扭曲
  if (escaped) {
    col += trans * textureLod(uStars, normalize(vel), 0.0).rgb * uStarBrightness;
  }
  return col;
}

vec3 rayDir(vec2 ndc) {
  return normalize(uCamFwd + uTanHalfFov * (ndc.x * uAspect * uCamRight + ndc.y * uCamUp));
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 col;
  if (uSamples <= 1) {
    col = trace(uCamPos, rayDir(ndc));
  } else {
    // 2x 旋转网格超采样
    vec2 o = uPixelSize * 0.25;
    col = 0.5 * (trace(uCamPos, rayDir(ndc + vec2(-o.x, -o.y))) +
                 trace(uCamPos, rayDir(ndc + vec2( o.x,  o.y))));
  }
  gl_FragColor = vec4(col, 1.0);
}
`;
