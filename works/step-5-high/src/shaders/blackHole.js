export const blackHoleFragmentShader = /* glsl */ `
precision highp float;

uniform vec2  uResolution;
uniform float uTime;
uniform vec3  uCameraPos;
uniform float uFov;
uniform float uCenterOffset;
uniform float uMass;
uniform float uSpin;
uniform float uLensing;
uniform float uTemperature;
uniform float uBrightness;
uniform float uThickness;
uniform float uSpeed;
uniform float uStarfield;

#define PI 3.14159265359
#define STEPS 152
#define DISK_OUTER 10.8

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    value += amplitude * noise2(p);
    p = rot * p * 2.03 + 17.17;
    amplitude *= 0.5;
  }
  return value;
}

vec3 starLayer(vec3 dir, float scale, float threshold, float size, float time) {
  vec2 uv = vec2(atan(dir.z, dir.x) / (2.0 * PI) + 0.5,
                 asin(clamp(dir.y, -1.0, 1.0)) / PI + 0.5);
  vec2 grid = uv * vec2(scale * 2.0, scale);
  vec2 cell = floor(grid);
  vec2 local = fract(grid);
  vec2 rnd = hash22(cell);
  vec2 starPos = 0.15 + rnd * 0.70;
  float d = length((local - starPos) * vec2(1.0, 1.18));
  float brightness = hash12(cell + 41.7);
  float exists = step(threshold, brightness);
  float core = smoothstep(size, 0.0, d);
  float halo = exp(-d * 15.0) * 0.10;
  float twinkle = 0.82 + 0.18 * sin(time * (0.7 + rnd.x * 1.8) + rnd.y * 30.0);
  float power = mix(0.35, 2.8, pow(brightness, 5.0));
  vec3 tint = mix(vec3(1.0, 0.78, 0.55), vec3(0.67, 0.80, 1.0), step(0.68, rnd.x));
  tint = mix(tint, vec3(1.0), step(0.93, rnd.y));
  return tint * (core + halo) * exists * power * twinkle;
}

vec3 starfield(vec3 dir) {
  vec3 col = vec3(0.0012, 0.0016, 0.0025);
  float band = exp(-pow(abs(dot(dir, normalize(vec3(0.28, 0.82, 0.50)))) * 4.2, 2.0));
  float cloud = fbm(dir.xz * 5.2 + dir.y * 2.4);
  float dust = fbm(dir.xy * 10.0 - dir.z * 3.0);
  col += vec3(0.018, 0.021, 0.030) * band * smoothstep(0.30, 0.82, cloud);
  col += vec3(0.028, 0.019, 0.014) * band * smoothstep(0.42, 0.86, dust) * 0.45;
  col += starLayer(dir, 115.0, 0.885, 0.040, uTime) * 0.80;
  col += starLayer(dir, 225.0, 0.910, 0.032, uTime) * 0.62;
  col += starLayer(dir, 430.0, 0.930, 0.026, uTime) * 0.42;
  return col;
}

vec3 diskColor(float temperature, float radius, float innerRadius) {
  float t = clamp((temperature - 2500.0) / 11500.0, 0.0, 1.0);
  float radial = clamp((radius - innerRadius) / (DISK_OUTER - innerRadius), 0.0, 1.0);
  vec3 cold = vec3(1.0, 0.115, 0.018);
  vec3 warm = vec3(1.0, 0.53, 0.16);
  vec3 hot  = vec3(0.72, 0.84, 1.0);
  vec3 col = mix(cold, warm, smoothstep(0.0, 0.46, t));
  col = mix(col, hot, smoothstep(0.46, 1.0, t));
  float whiteHeat = pow(1.0 - radial, 2.1) * (0.40 + t * 0.35);
  col = mix(col, vec3(1.0, 0.91, 0.73), whiteHeat);
  return col;
}

vec4 sampleDisk(vec3 p, vec3 rayDir, float innerRadius) {
  float radius = length(p.xz);
  if (radius < innerRadius || radius > DISK_OUTER) return vec4(0.0);

  float radial = (radius - innerRadius) / (DISK_OUTER - innerRadius);
  float angle = atan(p.z, p.x);
  float orbitalSpeed = (0.14 + 0.52 / max(radius * radius, 1.0))
                     * uSpeed * (0.62 + uMass * 0.38) * (0.75 + uSpin * 0.55);
  float flowingAngle = angle - uTime * orbitalSpeed;

  vec2 flowUV = vec2(cos(flowingAngle), sin(flowingAngle)) * (2.2 + radius * 1.35)
              + vec2(radius * 6.5, -uTime * 0.025 * uSpeed);
  float turbulence = fbm(flowUV);
  float fine = noise2(flowUV * 3.7 + turbulence * 2.0);
  float filaments = 0.5 + 0.5 * sin(radius * (38.0 + uSpin * 8.0) + turbulence * 11.0 + flowingAngle * 2.0);
  float rings = 0.5 + 0.5 * sin(radius * 13.0 - turbulence * 5.0);

  float innerFade = smoothstep(0.0, 0.055, radial);
  float outerFade = 1.0 - smoothstep(0.68, 1.0, radial);
  float radialFalloff = pow(max(1.0 - radial, 0.0), 0.42);
  float texture = (0.50 + turbulence * 0.82) * (0.72 + fine * 0.38);
  texture *= 0.76 + filaments * 0.30 + rings * 0.12;

  vec3 velocity = normalize(cross(vec3(0.0, 1.0, 0.0), vec3(p.x, 0.0, p.z)));
  float orbitalV = clamp(0.52 / sqrt(max(radius, 1.0)) * (0.72 + uSpin * 0.50), 0.0, 0.72);
  float mu = dot(velocity, -normalize(rayDir));
  float doppler = pow(clamp(1.0 / (1.0 - mu * orbitalV), 0.42, 2.4), 2.35);

  float gravityRedshift = sqrt(max(0.08, 1.0 - 1.0 / max(radius, 1.0)));
  vec3 col = diskColor(uTemperature, radius, innerRadius);
  float blueShift = clamp((doppler - 1.0) * 0.30, 0.0, 0.52);
  col = mix(col, vec3(0.70, 0.83, 1.0), blueShift);
  float intensity = innerFade * outerFade * radialFalloff * texture;
  intensity *= uBrightness * doppler * gravityRedshift * 3.15;
  float density = innerFade * outerFade * (0.52 + turbulence * 0.48);
  return vec4(col * intensity, density);
}

void main() {
  vec2 uv = (gl_FragCoord.xy * 2.0 - uResolution.xy) / uResolution.y;
  uv.x += uCenterOffset;

  vec3 forward = normalize(-uCameraPos);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = normalize(cross(right, forward));
  float tanFov = tan(radians(uFov) * 0.5);
  vec3 rayDir = normalize(forward + right * uv.x * tanFov + up * uv.y * tanFov);

  vec3 pos = uCameraPos;
  vec3 dir = rayDir;
  float h2 = dot(cross(pos, dir), cross(pos, dir));
  float innerRadius = mix(3.05, 2.18, uSpin);
  float diskThickness = uThickness * (0.72 + 0.28 * uMass);

  vec3 color = vec3(0.0);
  float transmittance = 1.0;
  bool captured = false;
  float closest = 100.0;

  for (int i = 0; i < STEPS; i++) {
    float r = length(pos);
    closest = min(closest, r);
    if (r < 1.015) {
      captured = true;
      break;
    }
    if (r > 42.0 && dot(pos, dir) > 0.0) break;

    float dt = clamp(r * 0.072, 0.022, 0.52);
    vec3 oldPos = pos;
    float r2 = max(r * r, 0.75);
    vec3 acceleration = -1.5 * h2 * pos / (r2 * r2 * r) * uLensing;
    vec3 newDir = normalize(dir + acceleration * dt);
    vec3 newPos = pos + newDir * dt;

    float sampleRadius = length(newPos.xz);
    if (sampleRadius > innerRadius && sampleRadius < DISK_OUTER && abs(newPos.y) < diskThickness * 2.4) {
      float radial = (sampleRadius - innerRadius) / (DISK_OUTER - innerRadius);
      float vertical = exp(-pow(newPos.y / max(diskThickness * (0.8 + radial), 0.015), 2.0));
      vec4 volumeDisk = sampleDisk(newPos, newDir, innerRadius);
      float weight = vertical * (0.16 + uThickness * 0.9) * clamp(dt * 2.0, 0.3, 1.0);
      color += transmittance * volumeDisk.rgb * volumeDisk.a * weight;
      transmittance *= 1.0 - clamp(volumeDisk.a * weight * 0.36, 0.0, 0.55);
    }

    if (oldPos.y * newPos.y < 0.0) {
      float crossT = -oldPos.y / (newPos.y - oldPos.y);
      vec3 hit = mix(oldPos, newPos, crossT);
      vec4 disk = sampleDisk(hit, newDir, innerRadius);
      float alpha = clamp(disk.a * (0.76 + uThickness * 1.25), 0.0, 0.94);
      color += transmittance * disk.rgb * alpha;
      transmittance *= 1.0 - alpha;
    }

    pos = newPos;
    dir = newDir;
    if (transmittance < 0.012) break;
  }

  if (!captured && transmittance > 0.0) {
    vec3 background = mix(vec3(0.0005, 0.0007, 0.0012), starfield(normalize(dir)), uStarfield);
    color += transmittance * background;
  }

  // The narrow photon ring is the unresolved light orbiting near the photon sphere.
  float impact = sqrt(max(h2, 0.0));
  float critical = 2.60 * sqrt(uLensing);
  float photonRing = exp(-pow((impact - critical) / 0.022, 2.0));
  float ringBreakup = 0.72 + 0.28 * sin(atan(dir.y, dir.x) * 7.0 + uTime * 0.08);
  color += transmittance * vec3(1.0, 0.61, 0.28) * photonRing * ringBreakup * 0.30 * uBrightness;

  // A very soft atmospheric halo keeps the shadow readable against bright disk light.
  float halo = exp(-pow((impact - critical * 1.05) / 0.16, 2.0));
  color += transmittance * vec3(0.24, 0.105, 0.032) * halo * 0.055 * uBrightness;

  gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
}
`;
