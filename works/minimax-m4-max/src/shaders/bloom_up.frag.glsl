// 3x3 tent upsample, blended additively into the next larger mip.

precision highp float;

uniform sampler2D tSrc;
uniform vec2 uTexel;     // source texel size
uniform vec2 uUvScale;   // 1 / destination size
uniform float uRadius;

out vec4 fragColor;

void main() {
  vec2 uv = gl_FragCoord.xy * uUvScale;
  vec2 d = uTexel * uRadius;
  vec3 c = texture(tSrc, uv).rgb * 4.0;
  c += (texture(tSrc, uv + vec2(d.x, 0.0)).rgb + texture(tSrc, uv - vec2(d.x, 0.0)).rgb
      + texture(tSrc, uv + vec2(0.0, d.y)).rgb + texture(tSrc, uv - vec2(0.0, d.y)).rgb) * 2.0;
  c += texture(tSrc, uv + d).rgb + texture(tSrc, uv - d).rgb
     + texture(tSrc, uv + vec2(d.x, -d.y)).rgb + texture(tSrc, uv + vec2(-d.x, d.y)).rgb;
  fragColor = vec4(c / 16.0, 1.0);
}
