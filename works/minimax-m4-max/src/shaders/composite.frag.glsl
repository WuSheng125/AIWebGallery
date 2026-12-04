// Final composite: bloom, exposure, filmic tone mapping, vignette, dithering.

precision highp float;

uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uResolution;
uniform float uBloom;
uniform float uBloomNorm;
uniform float uExposure;
uniform float uVignette;
uniform float uFrame;

out vec4 fragColor;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec3 c = texture(tScene, uv).rgb;
  vec3 b = texture(tBloom, uv).rgb * uBloomNorm;
  c = mix(c, b, uBloom) * uExposure;
  vec2 q = (uv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.45, 1.25, length(q));
  c = aces(c);
  c = pow(c, vec3(1.0 / 2.2));
  // triangular dither to hide banding in the dark sky
  float n = hash(gl_FragCoord.xy + uFrame * 17.0) + hash(gl_FragCoord.yx + uFrame * 31.0 + 7.0) - 1.0;
  c += n * (1.0 / 255.0);
  fragColor = vec4(c, 1.0);
}
