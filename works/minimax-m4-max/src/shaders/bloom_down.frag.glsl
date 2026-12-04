// 13-tap downsample (Jimenez, "Next Generation Post Processing in Call of Duty:
// Advanced Warfare"). The first pass uses a Karis average to suppress fireflies
// from tiny, very bright stars.

precision highp float;

uniform sampler2D tSrc;
uniform vec2 uTexel;     // source texel size
uniform vec2 uUvScale;   // 1 / destination size
uniform float uKaris;

out vec4 fragColor;

vec3 S(vec2 uv, vec2 o) { return texture(tSrc, uv + o * uTexel).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec2 uv = gl_FragCoord.xy * uUvScale;
  vec3 a = S(uv, vec2(-2.0, 2.0)), b = S(uv, vec2(0.0, 2.0)), c = S(uv, vec2(2.0, 2.0));
  vec3 d = S(uv, vec2(-2.0, 0.0)), e = S(uv, vec2(0.0, 0.0)), f = S(uv, vec2(2.0, 0.0));
  vec3 g = S(uv, vec2(-2.0, -2.0)), h = S(uv, vec2(0.0, -2.0)), i = S(uv, vec2(2.0, -2.0));
  vec3 j = S(uv, vec2(-1.0, 1.0)), k = S(uv, vec2(1.0, 1.0));
  vec3 l = S(uv, vec2(-1.0, -1.0)), m = S(uv, vec2(1.0, -1.0));

  vec3 g0 = (j + k + l + m) * 0.25;
  vec3 g1 = (a + b + d + e) * 0.25;
  vec3 g2 = (b + c + e + f) * 0.25;
  vec3 g3 = (d + e + g + h) * 0.25;
  vec3 g4 = (e + f + h + i) * 0.25;

  vec3 col;
  if (uKaris > 0.5) {
    float w0 = 0.5 / (1.0 + luma(g0));
    float w1 = 0.125 / (1.0 + luma(g1));
    float w2 = 0.125 / (1.0 + luma(g2));
    float w3 = 0.125 / (1.0 + luma(g3));
    float w4 = 0.125 / (1.0 + luma(g4));
    col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
  } else {
    col = g0 * 0.5 + (g1 + g2 + g3 + g4) * 0.125;
  }
  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}
