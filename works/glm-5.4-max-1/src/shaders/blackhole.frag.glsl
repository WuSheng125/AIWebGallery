// ============================================================================
//  Gargantua 风格黑洞 —— 全屏片元着色器
//
//  原理
//  ----
//  单位取 Schwarzschild 半径 rs = 1、光速 c = 1。对每个像素从相机沿视线方向
//  发出一条光线（零测地线），用 leapfrog 法逐步积分：
//        a = -1.5 * h^2 * p / |p|^5
//  其中 h = |p x v| 是守恒角动量。该式与 Schwarzschild 时空零测地线的
//  Binet 方程  u'' + u = 1.5 u^2  完全等价，因此光子球 (r = 1.5)、阴影临界
//  半径 (b = 3*sqrt(3)/2 ≈ 2.598)、引力透镜弯曲都自然涌现，无需任何贴图伪造。
//
//  吸积盘位于赤道面 y = 0。光线每步检测是否穿过盘面，穿过时采样程序化噪声得到
//  发光与不透明度，按从前到后顺序合成 —— 盘的远侧被弯折到黑洞上下方形成"光环"，
//  以及阴影下方的二级像，都由积分自然产生。
//
//  性能
//  ----
//  噪声全部基于一张 256x256 随机纹理 + 硬件双线性过滤（每次三维噪声仅 2 次采样），
//  主循环每步只做 1 次点积与 1 次 inversesqrt，积分核极小，适合核显实时运行。
// ============================================================================

uniform vec2  uResolution;
uniform float uTime;
uniform vec3  uCamPos;
uniform mat3  uCamBasis;      // 列向量: right, up, forward
uniform float uTanHalfFov;
uniform float uPixAng;        // 单像素角尺寸（弧度），用于保证星点不小于一个像素

uniform int   uMaxSteps;
uniform float uBend;          // 每步允许的光线偏转角（弧度），越小越精确
uniform float uEscapeRadius;
uniform float uLensing;       // 0 = 直线传播, 1 = 物理正确的 Schwarzschild 弯曲

uniform float uDiskInner;
uniform float uDiskOuter;
uniform float uDiskThickness;
uniform float uDiskBrightness;
uniform float uDiskTemp;
uniform float uDoppler;       // 0 = 电影观感（对称）, 1 = 相对论多普勒 + 引力红移
uniform float uNoiseScale;
uniform float uDiskSpeed;

uniform float uStarDensity;
uniform float uStarBrightness;
uniform float uNebula;
uniform sampler2D uBlackbody; // 色温 1000K ~ 31000K 的黑体色度查找表
uniform sampler2D uNoiseTex;  // 256x256 随机纹理（重复环绕 + 双线性）

in vec2 vUv;
out vec4 fragColor;

// ---------------------------------------------------------------- 哈希与噪声

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

// 三维 value noise：x/y 方向由硬件双线性完成平滑插值，z 方向两次采样后混合
// 注意：循环内的采样一律使用显式 LOD（textureLod），隐式导数在非一致控制流中
// 会让部分显卡（尤其是核显）生成极慢的代码
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec2 f2 = f.xy * f.xy * (3.0 - 2.0 * f.xy) + 0.5;
  vec2 slice = vec2(37.0, 17.0) * i.z;
  float a = textureLod(uNoiseTex, (i.xy + f2 + slice) * (1.0 / 256.0), 0.0).r;
  float b = textureLod(uNoiseTex, (i.xy + f2 + slice + vec2(37.0, 17.0)) * (1.0 / 256.0), 0.0).r;
  float u = f.z * f.z * (3.0 - 2.0 * f.z);
  return mix(a, b, u);
}

float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s * 1.0666667; // 归一化到 ~[0,1]
}

// 黑体色度（Tanner Helland 近似，由 JS 预烘焙成查找表）
vec3 blackbody(float kelvin) {
  return textureLod(uBlackbody, vec2((kelvin - 1000.0) * (1.0 / 30000.0), 0.5), 0.0).rgb;
}

// ---------------------------------------------------------------- 吸积盘

// 盘厚度分层采样：位置比例与权重（权重和为 1，保证总不透明度与厚度无关）
const float LAYER_F[3] = float[3](-1.0, 0.0, 1.0);
const float LAYER_W[3] = float[3](0.25, 0.5, 0.25);

// 盘面纹理：沿轨道方向拉长的细条纹（角向低频、径向高频 kr），
// 坐标用 (cos a, sin a) 保证绕一圈周期无缝
float diskPattern(float r, float phi, float tt, float kr) {
  float a = phi - tt;
  vec2 ca = vec2(cos(a), sin(a));
  return fbm(vec3(ca * 1.6, r * kr));
}

// 返回发光颜色（线性 HDR），alpha 为不透明度
vec3 diskShade(vec3 pos, vec3 dir, float r, out float alpha) {
  float phi = atan(pos.z, pos.x);

  // 开普勒角速度（M = 0.5）。差速旋转会让纹理随时间被剪切，因此采用双相采样交叉淡入，
  // 把剪切量限制在半个周期内，长时间运行也不会退化为细密条纹。
  float omega = sqrt(0.5 / (r * r * r)) * uDiskSpeed;
  const float P = 30.0;
  float t0 = fract(uTime / P);
  float t1 = fract(uTime / P + 0.5);
  float w = abs(t0 * 2.0 - 1.0);
  float kr = uNoiseScale * 0.75 * mix(0.3, 1.0, smoothstep(0.02, 0.4, abs(dir.y)));
  float n = mix(
    diskPattern(r, phi, omega * (t0 - 0.5) * P, kr),
    diskPattern(r, phi, omega * (t1 - 0.5) * P, kr),
    w);
  // 掠射时光线在盘内穿行很长，体积平均等效于对纹理做低通：按穿过路径的长度降低对比度、
  // 展宽内缘，既符合物理，也消除了分层采样在掠射角下的颗粒噪声
  float blur = min(uDiskThickness / max(abs(dir.y), 0.02), 3.0);
  float contrast = uDiskThickness < 0.003 ? 1.0 : clamp(abs(dir.y) / (uDiskThickness * kr), 0.0, 1.0);
  n = mix(0.5, n, contrast);

  float inFade = smoothstep(uDiskInner - 0.5 * blur, uDiskInner * 1.04 + 0.06 + blur, r);
  float outFade = 1.0 - smoothstep(uDiskOuter * 0.62, uDiskOuter, r);
  float em = pow(uDiskInner / r, 1.25) * inFade * outFade;

  float clump = smoothstep(0.3, 0.72, n);
  float rings = mix(0.5, 0.5 + 0.5 * sin(r * uNoiseScale * 4.0 + n * 6.0), contrast);
  float tex = (0.3 + 1.5 * clump) * (0.82 + 0.22 * rings);

  // 相对论集束 + 引力红移：朝向观察者的一侧更亮更蓝，远离的一侧更暗更红
  float shift = 1.0;
  if (uDoppler > 0.0) {
    float beta = clamp(sqrt(0.5 / max(r - 1.0, 0.05)), 0.0, 0.95);
    float gamma = inversesqrt(1.0 - beta * beta);
    vec3 tangent = vec3(-pos.z, 0.0, pos.x) / r;
    float doppler = 1.0 / (gamma * (1.0 + beta * dot(tangent, dir)));
    float grav = sqrt(max(1.0 - 1.0 / r, 0.0));
    shift = mix(1.0, doppler * grav, uDoppler);
  }

  float temp = uDiskTemp * pow(uDiskInner / r, 0.6) * shift;
  float boost = shift * shift * shift;
  alpha = clamp(tex * 1.1, 0.0, 1.0) * inFade * outFade;
  return blackbody(temp) * (uDiskBrightness * em * tex * boost);
}

// ---------------------------------------------------------------- 背景天空

vec3 starLayer(vec3 dir, float cells, float density, float bright, float sizeSigma) {
  vec3 a = abs(dir);
  vec2 uv;
  float face;
  if (a.x >= a.y && a.x >= a.z) {
    uv = dir.yz / a.x;
    face = dir.x > 0.0 ? 0.0 : 1.0;
  } else if (a.y >= a.z) {
    uv = dir.xz / a.y;
    face = dir.y > 0.0 ? 2.0 : 3.0;
  } else {
    uv = dir.xy / a.z;
    face = dir.z > 0.0 ? 4.0 : 5.0;
  }
  vec2 g = (uv * 0.5 + 0.5) * cells;
  vec2 id = floor(g);
  vec2 f = fract(g);
  vec3 h = hash33(vec3(id, face));
  vec3 h2 = hash33(vec3(id, face) + 19.19);
  float present = step(h2.z, density);
  vec2 d2 = f - (0.2 + 0.6 * h.xy);
  // 星点高斯半径不小于约 0.6 像素，避免低分辨率 / 旋转时闪烁
  float sigma = max(sizeSigma, 0.4 * uPixAng * cells);
  float q = dot(d2, d2) / (2.0 * sigma * sigma);
  float s = q < 12.0 ? exp(-q) : 0.0;
  float x = h2.x * h2.x;
  float mag = x * x * h2.x * 2.4 + 0.1; // 近似幂律亮度分布：多数暗、少数亮
  float temp = mix(2600.0, 11000.0, h2.y * h2.y);
  return blackbody(temp) * (s * mag * present * bright);
}

vec3 background(vec3 dir) {
  vec3 col = starLayer(dir, 150.0, uStarDensity * 0.10, uStarBrightness, 0.07);
  col += starLayer(dir, 380.0, uStarDensity * 0.14, uStarBrightness * 0.35, 0.08);
  col += starLayer(dir, 800.0, uStarDensity * 0.05, uStarBrightness * 0.12, 0.12);

  // 一条倾斜的银河带：fbm 云气 + 暗尘带
  vec3 bn = normalize(vec3(0.52, 0.78, 0.35));
  float t = dot(dir, bn);
  float band = exp(-t * t * 14.0);
  float f1 = fbm(dir * 3.0 + 4.0);
  float f2 = fbm(dir * 8.0 + 1.0);
  float dust = smoothstep(0.36, 0.74, f1);
  float lanes = smoothstep(0.22, 0.62, f2);
  vec3 neb = mix(vec3(0.50, 0.44, 0.90), vec3(0.95, 0.58, 0.38), smoothstep(0.3, 0.8, f2));
  col += neb * (band * dust * (0.3 + 0.7 * lanes) * uNebula * 0.30);
  col += vec3(0.012, 0.016, 0.030) * (0.4 + 0.6 * f1) * (0.5 + uNebula);
  return col;
}

// ---------------------------------------------------------------- 测地线积分

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / uResolution.y;
  vec3 rd = normalize(uCamBasis * vec3(ndc.x * uTanHalfFov * aspect, ndc.y * uTanHalfFov, 1.0));

  vec3 p = uCamPos;
  vec3 v = rd;
  vec3 hv = cross(p, v);
  float h2 = dot(hv, hv) * uLensing;
  // 使每步偏转角约为 uBend：dt = uBend * r^4 / (1.5 h^2)
  float invBend = h2 > 1e-6 ? uBend / (1.5 * h2) : 1e3;
  float esc2 = uEscapeRadius * uEscapeRadius;
  float bendK = -1.5 * h2;
  bool exact = uLensing > 0.999 && h2 < 6.75; // 阴影临界角动量 b^2 = 6.75

  vec3 col = vec3(0.0);
  float trans = 1.0;
  float halfT = uDiskThickness;
  vec2 seed = gl_FragCoord.xy;

  float r2 = dot(p, p);
  float ir = inversesqrt(r2);
  vec3 a = (bendK * ir * ir * ir * ir * ir) * p;

  for (int i = 0; i < uMaxSteps; i++) {
    // 物理精确的 Schwarzschild 情形下，光子球 (r = 1.5) 内向内运动的光线必然坠入视界，
    // 直接判定捕获：既符合物理，又避免大步长时在视界附近数值乱跳
    float inward = dot(p, v);
    if (r2 < 1.0 || (exact && r2 < 2.25 && inward < 0.0)) {
      trans = 0.0; // 落入事件视界
      break;
    }
    if (r2 > esc2 && inward > 0.0) {
      break; // 逃逸，稍后采样背景
    }

    float r = r2 * ir;
    // 步长同时受三方面约束：偏转角、几何尺度 (0.35r)、视界附近的分辨率
    float dt = min(min(invBend * r2 * r2, 0.35 * r), max(0.03, 0.3 * (r - 0.9)));

    // leapfrog（kick-drift-kick），每步只需计算一次加速度
    vec3 vh = v + a * (0.5 * dt);
    vec3 pn = p + vh * dt;
    float rn2 = dot(pn, pn);
    float irn = inversesqrt(rn2);
    vec3 an = (bendK * irn * irn * irn * irn * irn) * pn;
    vec3 vn = vh + an * (0.5 * dt);

    // 穿过赤道面 → 可能命中吸积盘（分层采样以体现厚度）
    if (p.y * pn.y < 0.0) {
      float invDy = 1.0 / (pn.y - p.y);
      for (int k = 0; k < 3; k++) {
        float off;
        float w;
        if (halfT < 0.003) {
          if (k > 0) break;
          off = 0.0;
          w = 1.0;
        } else {
          // 每像素微抖层位置以消除条带，但不影响噪声图案
          float jitter = (hash13(vec3(seed, float(k))) - 0.5) * 0.8;
          off = (LAYER_F[k] + jitter) * halfT;
          w = LAYER_W[k];
        }
        float tc = (off - p.y) * invDy;
        vec3 c = mix(p, pn, tc);
        float rc = length(c.xz);
        if (rc > uDiskInner && rc < uDiskOuter) {
          float alpha;
          vec3 e = diskShade(c, normalize(v), rc, alpha);
          float ak = 1.0 - pow(1.0 - alpha, w);
          col += trans * e * w;
          trans *= 1.0 - ak;
        }
      }
      if (trans < 0.01) break;
    }

    p = pn;
    v = vn;
    a = an;
    r2 = rn2;
    ir = irn;
  }

  if (trans > 0.0) {
    col += trans * background(normalize(v));
  }

  fragColor = vec4(col, 1.0);
}
